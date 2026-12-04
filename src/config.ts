import 'dotenv/config';

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const config = {
  token: requiredEnv('DISCORD_TOKEN'),
  clientId: requiredEnv('DISCORD_CLIENT_ID'),
  prefix: '.',
  webhookUrl: process.env.GOD_AUTHORITY_WEBHOOK_URL?.trim() || undefined,
  logoUrl: process.env.GOD_AUTHORITY_LOGO_URL?.trim() || undefined,
} as const;
