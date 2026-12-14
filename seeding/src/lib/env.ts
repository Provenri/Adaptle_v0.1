import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENV_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENV_PATH = join(ENV_DIR, '.env');

let loaded = false;

function loadEnv(): void {
  if (loaded) return;

  const target = process.env.SUPABASE_ENV;
  if (target && target !== 'staging' && target !== 'production') {
    throw new Error('SUPABASE_ENV must be either "staging" or "production".');
  }

  if (target) {
    const targetEnvPath = join(ENV_DIR, `.env.${target}`);
    if (!existsSync(targetEnvPath)) {
      throw new Error(
        `Missing ${targetEnvPath}. Copy the matching .env.${target}.example file and fill it in.`
      );
    }
    process.loadEnvFile(targetEnvPath);
  }

  if (existsSync(ENV_PATH)) process.loadEnvFile(ENV_PATH);
  loaded = true;
}

/** Loads the selected Supabase environment and shared seeding/.env once. */
export function requireEnv(name: string): string {
  loadEnv();
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Missing environment variable ${name}. Add it to seeding/.env or the selected Supabase env file.`
    );
  }
  return value;
}

export function optionalEnv(name: string, fallback: string): string {
  loadEnv();
  return process.env[name] || fallback;
}
