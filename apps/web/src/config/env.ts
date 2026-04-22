function getEnvVar(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing environment variable: ${key}`);
  }
  return value;
}

function getEnvVarOptional(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

export const env = {
  get AUTH_SECRET() {
    return getEnvVar('AUTH_SECRET');
  },
  get DATABASE_URL() {
    return getEnvVar('DATABASE_URL');
  },
  get NEXTAUTH_URL() {
    return getEnvVarOptional('NEXTAUTH_URL', 'http://localhost:3000');
  },
} as const;
