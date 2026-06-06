import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { resolveExternalLogin, type ResolveDeps, type ResolvedUser } from '@/lib/sso/resolve-external-login';
import { issueSessionCookie } from '@/lib/session-cookie';
import { logAudit } from '@/lib/audit';
import { OAUTH_STATE_COOKIE } from '@/lib/globauth-oauth';

/** glob-auth provider 식별자 — ExternalIdentity.provider 값(AuthProvider enum). */
const PROVIDER = 'SAAS' as const;
/** code/토큰 응답·userinfo 과대입력 방어용 상한. */
const MAX_PARAM_LEN = 2048;

/** resolveExternalLogin이 의존하는 prisma 연산. (/sso/likelion과 동일 구조, 자기완결 위해 별도 정의) */
const prismaDeps: ResolveDeps = {
  findIdentity: (provider, externalId) =>
    prisma.externalIdentity.findUnique({
      where: { provider_externalId: { provider, externalId } },
      select: { userId: true },
    }),
  findUserById: (id) =>
    prisma.user
      .findUnique({ where: { id }, select: { id: true, name: true, email: true, globalRole: true, sessionVersion: true } })
      .then((u) => (u ? { id: u.id, name: u.name, email: u.email, role: u.globalRole, sessionVersion: u.sessionVersion } : null)),
  findUserByEmail: (email) =>
    prisma.user
      .findUnique({ where: { email }, select: { id: true, name: true, email: true, globalRole: true, sessionVersion: true } })
      .then((u) => (u ? { id: u.id, name: u.name, email: u.email, role: u.globalRole, sessionVersion: u.sessionVersion } : null)),
  createUserWithIdentity: (provider, externalId, data) =>
    prisma.user
      .create({
        data: { email: data.email, name: data.name, externalIdentities: { create: { provider, externalId } } },
        select: { id: true, name: true, email: true, globalRole: true, sessionVersion: true },
      })
      .then((u) => ({ id: u.id, name: u.name, email: u.email, role: u.globalRole, sessionVersion: u.sessionVersion })),
  linkIdentity: async (provider, externalId, userId) => {
    await prisma.externalIdentity.create({ data: { provider, externalId, userId } });
  },
  // glob-auth OAuth 흐름엔 classId가 없어 호출되지 않지만, 타입 충족을 위해 구현.
  upsertEnrollment: async (userId, classId) => {
    await prisma.enrollment.upsert({
      where: { userId_classId: { userId, classId } },
      create: { userId, classId },
      update: {},
    });
  },
};

/** glob-auth 토큰 엔드포인트 응답에서 access_token 추출. 형식·길이 검증. */
async function exchangeCodeForToken(tokenEndpoint: string, clientId: string, clientSecret: string, redirectUri: string, code: string): Promise<string> {
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetch(tokenEndpoint, {
    method: 'POST',
    headers: {
      authorization: `Basic ${basic}`,
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri }),
  });
  if (!res.ok) throw new Error(`token exchange failed: ${res.status}`);
  const json = (await res.json()) as { access_token?: unknown };
  const token = json.access_token;
  if (typeof token !== 'string' || token.length === 0 || token.length > MAX_PARAM_LEN) {
    throw new Error('token response missing access_token');
  }
  return token;
}

/** glob-auth userinfo(`${apiEndpoint}/me`)에서 사용자 식별 정보(id·email·name)를 가져온다. */
async function fetchUserInfo(apiEndpoint: string, accessToken: string): Promise<{ externalId: string; email: string; name: string }> {
  const res = await fetch(`${apiEndpoint}/me`, {
    headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`userinfo failed: ${res.status}`);
  const u = (await res.json()) as Record<string, unknown>;

  const id = typeof u['id'] === 'string' ? u['id'] : typeof u['id'] === 'number' ? String(u['id']) : '';
  const email = typeof u['email'] === 'string' ? u['email'] : '';
  const name = typeof u['name'] === 'string' && u['name'].length > 0 ? u['name'] : email;
  if (!id) throw new Error('userinfo missing id');
  if (!email) throw new Error('userinfo missing email');
  return { externalId: id, email, name };
}

/**
 * campfire 유저 프로필을 glob-auth(원본) 기준으로 재동기화한다.
 * 사용자 매칭은 externalId로 이미 끝났으므로, 여기선 name/email만 최신화한다(매칭과 무관).
 * email은 유니크 제약이 있어 다른 유저와 충돌하면 건너뛴다(이름은 그대로 갱신).
 * 갱신값을 반영한 user를 반환 — 세션 쿠키가 최신 값을 담도록.
 */
async function syncProfile(user: ResolvedUser, info: { email: string; name: string }): Promise<ResolvedUser> {
  const data: { name?: string; email?: string } = {};
  if (info.name && info.name !== user.name) data.name = info.name;
  if (info.email && info.email !== user.email) {
    const clash = await prisma.user.findUnique({ where: { email: info.email }, select: { id: true } });
    if (!clash || clash.id === user.id) data.email = info.email;
    else console.warn(`[oauth:callback] email 동기화 건너뜀(다른 유저와 충돌): ${info.email}`);
  }
  if (Object.keys(data).length === 0) return user;
  await prisma.user.update({ where: { id: user.id }, data });
  return { ...user, ...data };
}

/**
 * glob-auth OAuth 콜백.
 * state(CSRF) 검증 → code 교환 → /api/me 조회 → 사용자 수렴 → campfire 세션 발급.
 * 모든 실패는 사유를 로깅하고 사용자는 /login으로(fail-closed).
 */
export async function GET(req: NextRequest) {
  const loginUrl = new URL('/login?error=sso', req.nextUrl.origin);
  const code = req.nextUrl.searchParams.get('code');
  const state = req.nextUrl.searchParams.get('state');

  if (!code || code.length > MAX_PARAM_LEN || !state) return NextResponse.redirect(loginUrl);

  // state 대조 — 위조 요청 차단. 쿠키는 1회용이므로 즉시 폐기.
  const cookieStore = await cookies();
  const expected = cookieStore.get(OAUTH_STATE_COOKIE)?.value;
  cookieStore.delete(OAUTH_STATE_COOKIE);
  if (!expected || expected !== state) {
    console.warn('[oauth:callback] state mismatch — 위조 의심, 로그인으로');
    return NextResponse.redirect(loginUrl);
  }

  // 설정 미비 = dormant.
  let tokenEndpoint: string, apiEndpoint: string, clientId: string, clientSecret: string, redirectUri: string;
  try {
    tokenEndpoint = env.globauth.tokenEndpoint();
    apiEndpoint = env.globauth.apiEndpoint();
    clientId = env.globauth.clientId();
    clientSecret = env.globauth.clientSecret();
    redirectUri = env.globauth.redirectUri();
  } catch {
    console.warn('[oauth:callback] oauth_* env 미설정 — dormant');
    return NextResponse.redirect(loginUrl);
  }

  try {
    const accessToken = await exchangeCodeForToken(tokenEndpoint, clientId, clientSecret, redirectUri, code);
    const info = await fetchUserInfo(apiEndpoint, accessToken);

    const resolved = await resolveExternalLogin(
      { provider: PROVIDER, externalId: info.externalId, email: info.email, name: info.name },
      prismaDeps,
    );
    // glob-auth(원본) 기준으로 프로필 최신화 후 그 값으로 세션 발급.
    const user = await syncProfile(resolved, { email: info.email, name: info.name });

    await issueSessionCookie(user);
    await logAudit({ userId: user.id, action: 'SSO_LOGIN', target: PROVIDER });

    return NextResponse.redirect(new URL('/', req.nextUrl.origin));
  } catch (err) {
    console.error('[oauth:callback] 로그인 실패:', err instanceof Error ? err.message : err);
    return NextResponse.redirect(loginUrl);
  }
}
