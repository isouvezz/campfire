import { NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { isSameOriginRequest } from '@campfire/shared';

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
      console.error('[Admin API Error]', error);
      Sentry.captureException(error);
      return NextResponse.json(
        { error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } },
        { status: 500 },
      );
    }
  };
}
