import { NextResponse } from 'next/server';
import { isSameOriginRequest } from '@campfire/shared';
import { env } from '@/lib/env';

// Sentry는 production에서만 동적 import. dev에서는 sentry/OpenTelemetry 의존성 트리를
// 끌어들이지 않아 turbopack resolve와 충돌하지 않음.
async function captureToSentry(error: unknown): Promise<void> {
  if (!env.isProduction) return;
  try {
    const sentry = await import('@sentry/nextjs');
    sentry.captureException(error);
  } catch {
    /* sentry init 실패는 silent */
  }
}

/**
 * Wraps an API route handler with try/catch to prevent Prisma errors from leaking.
 * Also enforces same-origin for state-changing methods (CSRF defense in depth).
 */
export function withErrorHandler<T extends unknown[]>(
  handler: (...args: T) => Promise<NextResponse>,
) {
  return async (...args: T): Promise<NextResponse> => {
    const req = args[0] as Request | undefined;
    if (req instanceof Request && !isSameOriginRequest({ method: req.method, getHeader: (n) => req.headers.get(n) })) {
      return NextResponse.json(
        { error: { code: 'FORBIDDEN', message: 'Cross-origin request blocked' } },
        { status: 403 },
      );
    }

    try {
      return await handler(...args);
    } catch (error) {
      console.error('[API Error]', error);
      void captureToSentry(error);
      return NextResponse.json(
        { error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } },
        { status: 500 },
      );
    }
  };
}
