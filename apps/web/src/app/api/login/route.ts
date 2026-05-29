import { NextResponse } from 'next/server';
import { compare } from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { cookies } from 'next/headers';
import { encode } from 'next-auth/jwt';
import { env } from '@/lib/env';
import { getMaxLoginAttempts } from '@/lib/system-settings';

// 로그인 시도 제한 (IP 기반, 메모리)
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 60 * 1000; // 1분

async function checkRateLimit(ip: string): Promise<boolean> {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  const maxAttempts = await getMaxLoginAttempts();

  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }

  if (entry.count >= maxAttempts) {
    return false;
  }

  entry.count++;
  return true;
}

export async function POST(req: Request) {
  try {
    // IP 기반 rate limit
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
    if (!(await checkRateLimit(ip))) {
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

    if (!user.passwordHash) {
      // 외부(SSO) 전용 계정 — 자체 비밀번호 없음. password 로그인 불가.
      return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' } }, { status: 401 });
    }

    const valid = await compare(password, user.passwordHash);
    if (!valid) {
      return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' } }, { status: 401 });
    }

    const secret = env.auth.secret();

    const isSecure = env.auth.nextauthUrl.startsWith('https');
    const cookieName = isSecure ? '__Secure-authjs.session-token' : 'authjs.session-token';

    const token = await encode({
      token: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.globalRole,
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

    // 감사 로그
    const { logAudit } = await import('@/lib/audit');
    await logAudit({ userId: user.id, action: 'LOGIN', target: user.email });

    // 성공 시 rate limit 카운트 리셋
    loginAttempts.delete(ip);

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[login]', err);
    return NextResponse.json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } }, { status: 500 });
  }
}
