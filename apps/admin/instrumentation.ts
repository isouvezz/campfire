export async function register() {
  // dev에서는 Sentry 비활성 — turbopack의 serverExternalPackages resolve와 충돌.
  if (process.env['NODE_ENV'] !== 'production') return;
  if (process.env['NEXT_RUNTIME'] === 'nodejs') {
    await import('./sentry.server.config');
  }
  if (process.env['NEXT_RUNTIME'] === 'edge') {
    await import('./sentry.edge.config');
  }
}

export async function onRequestError(
  ...args: Parameters<typeof import('@sentry/nextjs')['onRequestError']>
): Promise<void> {
  if (process.env['NODE_ENV'] !== 'production') return;
  const sentry = await import('@sentry/nextjs');
  sentry.onRequestError(...args);
}
