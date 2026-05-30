import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyPassword } from '@/lib/auth-password';
import { cookies } from 'next/headers';
import { encode } from 'next-auth/jwt';
import { logAudit } from '@/lib/audit';
import { redisRateLimit } from '@/lib/redis-rate-limit';

export async function POST(req: Request) {
  try {
    // Rate limit: 5 attempts per minute per IP (Redis 공유 — 재시작/확장에도 일관, H3).
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
    if (!(await redisRateLimit(`admin-login:${ip}`, 5, 60))) {
      return NextResponse.json({ error: 'Too many login attempts. Try again later.' }, { status: 429 });
    }

    const { email, password } = (await req.json()) as { email: string; password: string };

    if (!email || !password) {
      return NextResponse.json({ error: 'Email and password required' }, { status: 400 });
    }

    const user = await prisma.user.findUnique({ where: { email } });

    // 사용자 부재 시에도 bcrypt 비교를 수행해 응답시간을 균일화한다(timing enumeration 방지, M2).
    const valid = await verifyPassword(password, user?.passwordHash);

    // 부재·비활성·비-ADMIN·SSO 전용(비번 없음)·비번 불일치 — 모두 동일 401로 거부.
    // (비-ADMIN을 403으로 따로 응답하면 계정 존재·역할이 노출되므로 401로 통일, M2.)
    if (!user || !user.isActive || user.globalRole !== 'ADMIN' || !user.passwordHash || !valid) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    // L3: AUTH_SECRET 미설정 시 빈 문자열로 폴백하면 누구나 토큰을 위조할 수 있으므로 거부.
    const secret = process.env['AUTH_SECRET'];
    if (!secret) {
      console.error('[admin:login] AUTH_SECRET 미설정 — 토큰 발급 불가');
      return NextResponse.json({ error: 'Server misconfiguration' }, { status: 500 });
    }
    const isSecure = (process.env['NEXTAUTH_URL'] ?? '').startsWith('https');
    const cookieName = isSecure ? '__Secure-authjs.session-token' : 'authjs.session-token';

    const token = await encode({
      token: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.globalRole,
        sessionVersion: user.sessionVersion,
      },
      secret,
      salt: cookieName,
    });

    const cookieStore = await cookies();
    cookieStore.set(cookieName, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 30 * 24 * 60 * 60,
      secure: isSecure,
    });

    await logAudit({ userId: user.id, action: 'ADMIN_LOGIN', target: user.email });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[admin:login]', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
