import { NextResponse } from 'next/server';
import { compare } from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { cookies } from 'next/headers';
import { encode } from 'next-auth/jwt';
import { logAudit } from '@/lib/audit';
import { rateLimit } from '@/lib/rate-limit';

export async function POST(req: Request) {
  try {
    // Rate limit: 5 attempts per minute per IP
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
    if (!rateLimit(ip, 5, 60000)) {
      return NextResponse.json({ error: 'Too many login attempts. Try again later.' }, { status: 429 });
    }

    const { email, password } = (await req.json()) as { email: string; password: string };

    if (!email || !password) {
      return NextResponse.json({ error: 'Email and password required' }, { status: 400 });
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    // 비활성/정지 계정 차단
    if (!user.isActive) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    // ADMIN만 허용
    if (user.globalRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Admin access only' }, { status: 403 });
    }

    if (!user.passwordHash) {
      // 외부(SSO) 전용 계정 — 자체 비밀번호 없음. password 로그인 불가.
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    const valid = await compare(password, user.passwordHash);
    if (!valid) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    const secret = process.env['AUTH_SECRET'] ?? '';
    const isSecure = (process.env['NEXTAUTH_URL'] ?? '').startsWith('https');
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

    await logAudit({ userId: user.id, action: 'ADMIN_LOGIN', target: user.email });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[admin:login]', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
