import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { env } from '@/lib/env';
import { OAUTH_STATE_COOKIE, OAUTH_COURSE_COOKIE, isValidCourseId } from '@/lib/globauth-oauth';

/** state/course 쿠키 유효시간(초). 로그인 왕복에 충분하면서 짧게. */
const STATE_TTL_SEC = 600;

/**
 * glob-auth OAuth Authorization Code 흐름 시작.
 * state를 생성·쿠키 저장 후 IdP의 /oauth/authorize로 리다이렉트한다.
 * 콜백(/oauth/callback)에서 쿠키 state와 쿼리 state를 대조해 CSRF를 막는다.
 */
export async function GET(req: NextRequest) {
  const loginUrl = new URL('/login?error=sso', req.nextUrl.origin);

  // 설정 미비 = 기능 dormant. 500 대신 로그인으로 graceful 리다이렉트.
  let authorizeEndpoint: string;
  let clientId: string;
  let redirectUri: string;
  let scope: string;
  try {
    authorizeEndpoint = env.globauth.authorizeEndpoint();
    clientId = env.globauth.clientId();
    redirectUri = env.globauth.redirectUri();
    scope = env.globauth.scope();
  } catch {
    console.warn('[oauth:start] oauth_* env 미설정 — dormant, 로그인으로 리다이렉트');
    return NextResponse.redirect(loginUrl);
  }

  const state = crypto.randomUUID();

  const authorizeUrl = new URL(authorizeEndpoint);
  authorizeUrl.searchParams.set('response_type', 'code');
  authorizeUrl.searchParams.set('client_id', clientId);
  authorizeUrl.searchParams.set('redirect_uri', redirectUri);
  authorizeUrl.searchParams.set('scope', scope);
  authorizeUrl.searchParams.set('state', state);

  const secure = redirectUri.startsWith('https');
  const cookieStore = await cookies();
  cookieStore.set(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/oauth',
    maxAge: STATE_TTL_SEC,
    secure,
  });

  // 부트캠프 등에서 진입한 course_id를 콜백까지 전달(자동가입 대상). 형식 검증 후에만 저장.
  const courseId = req.nextUrl.searchParams.get('course_id');
  if (isValidCourseId(courseId)) {
    cookieStore.set(OAUTH_COURSE_COOKIE, courseId, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/oauth',
      maxAge: STATE_TTL_SEC,
      secure,
    });
  }

  return NextResponse.redirect(authorizeUrl);
}
