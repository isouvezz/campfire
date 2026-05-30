import { NextResponse } from 'next/server';
import { compare } from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { issueSessionCookie } from '@/lib/session-cookie';
import { getMaxLoginAttempts } from '@/lib/system-settings';
import { redisRateLimit } from '@/lib/redis-rate-limit';

const RATE_LIMIT_WINDOW_SEC = 60; // 1분

export async function POST(req: Request) {
  try {
    // IP 기반 rate limit — web×2 레플리카 공유(Redis). 성공 시 카운터를 리셋하지 않아
    // 한 계정 로그인 성공으로 다른 계정 brute-force 예산을 회복하는 우회를 막는다(H3).
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
    const maxAttempts = await getMaxLoginAttempts();
    if (!(await redisRateLimit(`login:${ip}`, maxAttempts, RATE_LIMIT_WINDOW_SEC))) {
      return NextResponse.json(
        { error: { code: 'RATE_LIMITED', message: '로그인 시도가 너무 많습니다. 1분 후 다시 시도하세요.' } },
        { status: 429 },
      );
    }

    const { email, password } = (await req.json()) as { email: string; password: string };

    if (!email || !password) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Email and password required' } }, { status: 400 });
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' } }, { status: 401 });
    }

    if (!user.isActive) {
      // 비활성/정지 계정 — 로그인 차단.
      return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' } }, { status: 401 });
    }

    if (!user.passwordHash) {
      // 외부(SSO) 전용 계정 — 자체 비밀번호 없음. password 로그인 불가.
      return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' } }, { status: 401 });
    }

    const valid = await compare(password, user.passwordHash);
    if (!valid) {
      return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' } }, { status: 401 });
    }

    await issueSessionCookie({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.globalRole,
    });

    // 감사 로그
    const { logAudit } = await import('@/lib/audit');
    await logAudit({ userId: user.id, action: 'LOGIN', target: user.email });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[login]', err);
    return NextResponse.json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } }, { status: 500 });
  }
}
