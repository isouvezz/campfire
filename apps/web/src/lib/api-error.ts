import { NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function isOriginAllowed(req: Request): boolean {
  if (!STATE_CHANGING_METHODS.has(req.method)) return true;

  const origin = req.headers.get('origin');
  const referer = req.headers.get('referer');
  // 헤더가 둘 다 없으면 비브라우저 요청 (서버 호출, 테스트, CLI) — 통과.
  // 브라우저는 cross-origin POST/PUT/PATCH/DELETE 시 Origin을 항상 전송함.
  if (!origin && !referer) return true;

  const host = req.headers.get('host');
  if (!host) return false;

  const expectedOrigins = [`https://${host}`, `http://${host}`];

  if (origin) return expectedOrigins.includes(origin);
  if (referer) return expectedOrigins.some((o) => referer.startsWith(o + '/') || referer === o);
  return false;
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
    if (req instanceof Request && !isOriginAllowed(req)) {
      return NextResponse.json(
        { error: { code: 'FORBIDDEN', message: 'Cross-origin request blocked' } },
        { status: 403 },
      );
    }

    try {
      return await handler(...args);
    } catch (error) {
      console.error('[API Error]', error);
      Sentry.captureException(error);
      return NextResponse.json(
        { error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } },
        { status: 500 },
      );
    }
  };
}
