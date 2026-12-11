const { randomBytes, randomUUID, scrypt: scryptCallback } = require('node:crypto');
const { promisify } = require('node:util');
const { Client } = require('pg');

const scrypt = promisify(scryptCallback);

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const displayName = process.env.ADMIN_DISPLAY_NAME?.trim() || 'Marketplace Admin';

  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) throw new Error('ADMIN_EMAIL must be a valid email address');
  if (!password || password.length < 12 || password.length > 128) {
    throw new Error('ADMIN_PASSWORD must contain 12 to 128 characters');
  }

  const salt = randomBytes(16).toString('hex');
  const derivedKey = await scrypt(password, salt, 64);
  const passwordHash = `${salt}:${derivedKey.toString('hex')}`;
  const client = new Client({ connectionString: databaseUrl });

  await client.connect();
  try {
    const result = await client.query(`
      INSERT INTO admin_users (id, email, password_hash, display_name)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (email) DO UPDATE
      SET password_hash = EXCLUDED.password_hash,
          display_name = EXCLUDED.display_name,
          updated_at = CURRENT_TIMESTAMP
      RETURNING id, email, display_name
    `, [randomUUID(), email, passwordHash, displayName]);
    console.log(`Admin provisioned: ${result.rows[0].email} (${result.rows[0].display_name})`);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
