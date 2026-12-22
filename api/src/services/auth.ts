import { createHash, createHmac, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { HttpRequest } from '@azure/functions';
import type { LoginInput, PasswordResetInput, RegisterInput } from '../../../shared/schemas/validation.js';
import type { AdminUser, PasswordReset, PublicUser, User } from '../../../shared/types/entities.js';
import { BadRequestError, ConflictError, UnauthorizedError } from '../errors/errorTypes.js';
import type { IDatabaseService } from './database.js';

const scrypt = promisify(scryptCallback);
const TOKEN_TTL_SECONDS = 60 * 60;
/** How long an emailed link to reset a password works. */
export const RESET_TTL_MINUTES = 60;
/** More links than this in an hour are not sent, so nobody can fill a mailbox with them. */
const MAX_RESETS_PER_HOUR = 3;

const hashResetToken = (token: string) => createHash('sha256').update(token).digest('hex');

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derivedKey = await scrypt(password, salt, 64) as Buffer;
  return `${salt}:${derivedKey.toString('hex')}`;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  displayName: string;
  role: User['role'];
  sellerId?: string;
}

export interface IAuthService {
  register(input: RegisterInput): Promise<PublicUser>;
  login(input: LoginInput): Promise<{ user: PublicUser; token: string; expiresIn: number }>;
  authenticate(request: HttpRequest): AuthenticatedUser;
  /** A new link's code for this email's account, or null when there is no account or too many links were asked for. */
  startPasswordReset(email: string): Promise<{ user: User; token: string } | null>;
  /** Sets the new password, uses up the link and every other one for the account, and signs the person in. */
  resetPassword(input: PasswordResetInput): Promise<{ user: PublicUser; token: string; expiresIn: number }>;
}

function publicUser(user: User): PublicUser {
  const { passwordHash: _passwordHash, ...safeUser } = user;
  return safeUser;
}

function publicAdminUser(admin: AdminUser): PublicUser {
  return {
    id: admin.id,
    email: admin.email,
    displayName: admin.displayName,
    role: 'admin',
    createdAt: admin.createdAt,
    updatedAt: admin.updatedAt,
  };
}

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

export class JwtAuthService implements IAuthService {
  private readonly issuer = process.env.AUTH_ISSUER ?? 'marketplace-api';
  private readonly audience = process.env.AUTH_AUDIENCE ?? 'marketplace';

  constructor(private readonly database: IDatabaseService) {
    const secret = process.env.AUTH_JWT_SECRET;
    if (process.env.AZURE_FUNCTIONS_ENVIRONMENT !== 'Development' && (!secret || secret.length < 32)) {
      throw new Error('AUTH_JWT_SECRET (at least 32 characters) is required');
    }
  }

  private get secret(): string {
    const secret = process.env.AUTH_JWT_SECRET;
    if (!secret) throw new Error('AUTH_JWT_SECRET must be set before using authentication');
    return secret;
  }

  async register(input: RegisterInput): Promise<PublicUser> {
    const existing = await this.database.findOne<User>('users', { email: input.email });
    if (existing) throw new ConflictError('An account with this email already exists');
    const passwordHash = await hashPassword(input.password);
    const now = new Date().toISOString();
    const user = await this.database.create<User>('users', {
      id: randomUUID(),
      email: input.email,
      displayName: input.displayName,
      passwordHash,
      role: 'shopper',
      createdAt: now,
      updatedAt: now,
    });
    return publicUser(user);
  }

  async login(input: LoginInput): Promise<{ user: PublicUser; token: string; expiresIn: number }> {
    const admin = await this.database.findOne<AdminUser>('adminUsers', { email: input.email });
    const user = admin ? null : await this.database.findOne<User>('users', { email: input.email });
    const passwordMatches = admin
      ? await this.verifyPassword(input.password, admin.passwordHash)
      : user
        ? await this.verifyPassword(input.password, user.passwordHash)
        : false;
    if (!passwordMatches || (!user && !admin)) throw new UnauthorizedError('Invalid email or password');

    const publicIdentity = user ? publicUser(user) : publicAdminUser(admin!);
    const issuedAt = Math.floor(Date.now() / 1000);
    const claims = {
      sub: publicIdentity.id,
      email: publicIdentity.email,
      displayName: publicIdentity.displayName,
      role: publicIdentity.role,
      ...(publicIdentity.sellerId ? { sellerId: publicIdentity.sellerId } : {}),
      iss: this.issuer,
      aud: this.audience,
      iat: issuedAt,
      exp: issuedAt + TOKEN_TTL_SECONDS,
    };
    const header = encode({ alg: 'HS256', typ: 'JWT' });
    const payload = encode(claims);
    const unsigned = `${header}.${payload}`;
    const signature = createHmac('sha256', this.secret).update(unsigned).digest('base64url');
    return { user: publicIdentity, token: `${unsigned}.${signature}`, expiresIn: TOKEN_TTL_SECONDS };
  }

  authenticate(request: HttpRequest): AuthenticatedUser {
    const authorization = request.headers.get('authorization');
    const match = authorization?.match(/^Bearer\s+([^\s]+)$/i);
    if (!match) throw new UnauthorizedError();
    const [headerPart, claimsPart, signature, extra] = match[1].split('.');
    if (!headerPart || !claimsPart || !signature || extra) throw new UnauthorizedError('Invalid access token');
    try {
      const header = JSON.parse(Buffer.from(headerPart, 'base64url').toString()) as { alg?: string; typ?: string };
      const claims = JSON.parse(Buffer.from(claimsPart, 'base64url').toString()) as Record<string, unknown>;
      if (header.alg !== 'HS256' || header.typ !== 'JWT') throw new Error('Unsupported token algorithm');
      const expected = createHmac('sha256', this.secret).update(`${headerPart}.${claimsPart}`).digest();
      const received = Buffer.from(signature, 'base64url');
      if (expected.length !== received.length || !timingSafeEqual(expected, received)) throw new Error('Bad signature');
      const now = Math.floor(Date.now() / 1000);
      if (
        claims.iss !== this.issuer ||
        claims.aud !== this.audience ||
        typeof claims.exp !== 'number' ||
        claims.exp <= now ||
        typeof claims.sub !== 'string' ||
        typeof claims.email !== 'string' ||
        typeof claims.displayName !== 'string' ||
        !['shopper', 'seller', 'admin'].includes(String(claims.role))
      ) throw new Error('Invalid claims');
      return {
        id: claims.sub,
        email: claims.email,
        displayName: claims.displayName,
        role: claims.role as User['role'],
        ...(typeof claims.sellerId === 'string' ? { sellerId: claims.sellerId } : {}),
      };
    } catch {
      throw new UnauthorizedError('Invalid or expired access token');
    }
  }

  async startPasswordReset(email: string): Promise<{ user: User; token: string } | null> {
    // Admin accounts are not reset by email.
    const user = await this.database.findOne<User>('users', { email });
    if (!user) return null;
    const hourAgo = Date.now() - 60 * 60 * 1000;
    const recent = (await this.database.findAll<PasswordReset>('passwordResets', { filter: { userId: user.id } }))
      .filter(({ createdAt }) => new Date(createdAt).getTime() > hourAgo);
    if (recent.length >= MAX_RESETS_PER_HOUR) return null;
    const token = randomBytes(32).toString('base64url');
    await this.database.create<PasswordReset>('passwordResets', {
      id: randomUUID(),
      userId: user.id,
      tokenHash: hashResetToken(token),
      expiresAt: new Date(Date.now() + RESET_TTL_MINUTES * 60 * 1000).toISOString(),
      usedAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    return { user, token };
  }

  async resetPassword({ token, password }: PasswordResetInput): Promise<{ user: PublicUser; token: string; expiresIn: number }> {
    const reset = await this.database.findOne<PasswordReset>('passwordResets', { tokenHash: hashResetToken(token) });
    const user = reset && !reset.usedAt && new Date(reset.expiresAt).getTime() > Date.now()
      ? await this.database.findById<User>('users', reset.userId)
      : null;
    if (!reset || !user) throw new BadRequestError('This reset link has expired or was already used. Ask for a new one.');
    const passwordHash = await hashPassword(password);
    const usedAt = new Date().toISOString();
    await this.database.transaction(async (trx) => {
      await trx.update<User>('users', user.id, { passwordHash });
      const open = await trx.findAll<PasswordReset>('passwordResets', { filter: { userId: user.id, usedAt: null } });
      for (const { id } of open) await trx.update<PasswordReset>('passwordResets', id, { usedAt });
    });
    return this.login({ email: user.email, password });
  }

  private async verifyPassword(password: string, storedHash: string): Promise<boolean> {
    const [salt, hash] = storedHash.split(':');
    if (!salt || !hash) return false;
    const expected = Buffer.from(hash, 'hex');
    const actual = await scrypt(password, salt, expected.length) as Buffer;
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }
}
