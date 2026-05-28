import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { VALID_LEVELS, VALID_SOURCES, LIMITS, type ClientLogPayload } from '@/lib/client-log/types';

/**
 * POST /api/v1/client-log
 * 클라이언트 측 사고/품질/에러 로그 push (인증 + rate limit + 검증).
 */

const RATE_LIMIT_MAX = 60; // 자동 포착 추가로 30 → 60 상향
const RATE_LIMIT_WINDOW_MS = 60_000;
const rateLimit = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const entry = rateLimit.get(userId);
  if (!entry || entry.resetAt < now) {
    rateLimit.set(userId, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_LIMIT_MAX) return false;
  entry.count++;
  return true;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function optStr(v: unknown, max: number): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v.slice(0, max) : undefined;
}

export function validate(body: unknown): ClientLogPayload | null {
  if (!isPlainObject(body)) return null;
  const b = body;
  if (typeof b['level'] !== 'string' || !VALID_LEVELS.has(b['level'])) return null;
  if (typeof b['source'] !== 'string' || !VALID_SOURCES.has(b['source'])) return null;
  if (typeof b['message'] !== 'string' || b['message'].length === 0 || b['message'].length > LIMITS.message) return null;
  if (b['context'] !== undefined && !isPlainObject(b['context'])) return null;
  if (b['diagnostics'] !== undefined && !isPlainObject(b['diagnostics'])) return null;
  // diagnostics 크기 상한 — 과대 payload 차단.
  if (b['diagnostics'] !== undefined && JSON.stringify(b['diagnostics']).length > LIMITS.diagnosticsJson) return null;

  return {
    level: b['level'] as ClientLogPayload['level'],
    source: b['source'] as ClientLogPayload['source'],
    message: b['message'],
    pathname: optStr(b['pathname'], 500),
    stack: optStr(b['stack'], LIMITS.stack),
    fingerprint: optStr(b['fingerprint'], 64),
    appVersion: optStr(b['appVersion'], 100),
    browser: optStr(b['browser'], 100),
    os: optStr(b['os'], 100),
    diagnostics: b['diagnostics'] as ClientLogPayload['diagnostics'],
    context: b['context'] as Record<string, unknown> | undefined,
  };
}

export const POST = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  if (!checkRateLimit(session.user.id)) {
    return NextResponse.json({ error: { code: 'RATE_LIMITED', message: 'Too many client logs' } }, { status: 429 });
  }

  const body: unknown = await req.json().catch(() => null);
  const parsed = validate(body);
  if (!parsed) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid payload' } }, { status: 400 });
  }

  await prisma.clientLog.create({
    data: {
      userId: session.user.id,
      level: parsed.level,
      source: parsed.source,
      message: parsed.message,
      pathname: parsed.pathname ?? null,
      stack: parsed.stack ?? null,
      fingerprint: parsed.fingerprint ?? null,
      appVersion: parsed.appVersion ?? null,
      browser: parsed.browser ?? null,
      os: parsed.os ?? null,
      ...(parsed.diagnostics !== undefined ? { diagnostics: parsed.diagnostics as object } : {}),
      ...(parsed.context !== undefined ? { context: parsed.context as object } : {}),
    },
  });

  return NextResponse.json({ data: { ok: true } }, { status: 201 });
});
