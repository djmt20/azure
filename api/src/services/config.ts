export interface AppConfig {
  environment: string;
  databaseUrl?: string;
  storageConnectionString?: string;
  jwtIssuer: string;
  jwtAudience: string;
  jwtSecret?: string;
}

export function requireSetting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export function loadConfig(): AppConfig {
  return {
    environment: process.env.AZURE_FUNCTIONS_ENVIRONMENT ?? 'Production',
    databaseUrl: process.env.DATABASE_URL,
    storageConnectionString: process.env.STORAGE_CONNECTION_STRING,
    jwtIssuer: process.env.AUTH_ISSUER ?? 'marketplace-api',
    jwtAudience: process.env.AUTH_AUDIENCE ?? 'marketplace',
    jwtSecret: process.env.AUTH_JWT_SECRET,
  };
}
