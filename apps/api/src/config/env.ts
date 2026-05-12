import dotenv from 'dotenv';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, '../../../../.env') });

function required(key: string): string {
  const val = process.env[key];
  if (!val) throw new Error(`Missing env: ${key}`);
  return val;
}

function optional(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

export const config = {
  port: parseInt(optional('API_PORT', '3001'), 10),
  cors: {
    origin: optional('CORS_ORIGIN', 'http://localhost:3000').split(',').map((s) => s.trim()),
  },
  database: {
    url: required('DATABASE_URL'),
  },
  redis: {
    url: optional('REDIS_URL', 'redis://localhost:6379'),
  },
  auth: {
    secret: required('AUTH_SECRET'),
  },
  internalToken: optional('INTERNAL_SCHEDULER_TOKEN', ''),
} as const;
