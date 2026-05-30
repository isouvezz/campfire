import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyPassword } from '@/lib/auth-password';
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

    // 사용자 부재 시에도 bcrypt 비교를 수행해 응답시간을 균일화한다(timing enumeration 방지, M2).
    const valid = await verifyPassword(password, user?.passwordHash);

    // 부재·비활성·SSO 전용(비번 없음)·비번 불일치 — 모두 동일 응답으로 거부(존재 여부 비노출).
    if (!user || !user.isActive || !user.passwordHash || !valid) {
      return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' } }, { status: 401 });
    }

    await issueSessionCookie({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.globalRole,
      sessionVersion: user.sessionVersion,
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
