import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

/**
 * POST /api/v1/client-log
 * 클라이언트 측 사고/품질 로그 push (인증 + rate limit).
 */

const VALID_LEVELS = new Set(['error', 'warn', 'info']);
const VALID_SOURCES = new Set(['video', 'voice', 'socket', 'media']);

// in-memory rate limit — 사용자당 30/분.
// 멀티 web 인스턴스 시 redis 권장이나 현재 단일 인스턴스라 충분.
const RATE_LIMIT_MAX = 30;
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

interface ClientLogPayload {
  level: 'error' | 'warn' | 'info';
  source: 'video' | 'voice' | 'socket' | 'media';
  message: string;
  context?: Record<string, unknown>;
}

function validate(body: unknown): ClientLogPayload | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (typeof b['level'] !== 'string' || !VALID_LEVELS.has(b['level'])) return null;
  if (typeof b['source'] !== 'string' || !VALID_SOURCES.has(b['source'])) return null;
  if (typeof b['message'] !== 'string' || b['message'].length === 0 || b['message'].length > 500) return null;
  if (b['context'] !== undefined && (typeof b['context'] !== 'object' || b['context'] === null || Array.isArray(b['context']))) return null;
  return {
    level: b['level'] as ClientLogPayload['level'],
    source: b['source'] as ClientLogPayload['source'],
    message: b['message'],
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
      ...(parsed.context !== undefined ? { context: parsed.context as object } : {}),
    },
  });

  return NextResponse.json({ data: { ok: true } }, { status: 201 });
});
