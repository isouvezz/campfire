import { cookies } from 'next/headers';
import { encode } from 'next-auth/jwt';
import { env } from './env';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: string;
  /** 발급 시점 세션 버전 — DB 값과 불일치 시 무효화(비번 변경 후 세션 폐기, M1). */
  sessionVersion: number;
}

/**
 * campfire NextAuth JWT 세션 쿠키를 발급한다.
 * /api/login(자체 로그인)과 /sso/likelion(핸드오프)이 공유하는 단일 경로.
 */
export async function issueSessionCookie(user: SessionUser): Promise<void> {
  const secret = env.auth.secret();
  const isSecure = env.auth.nextauthUrl.startsWith('https');
  const cookieName = isSecure ? '__Secure-authjs.session-token' : 'authjs.session-token';

  const token = await encode({
    token: { id: user.id, name: user.name, email: user.email, role: user.role, sessionVersion: user.sessionVersion },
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
}
