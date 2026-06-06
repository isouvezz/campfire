import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { resolveExternalLogin, type ResolveDeps, type ResolvedUser } from '@/lib/sso/resolve-external-login';
import { issueSessionCookie } from '@/lib/session-cookie';
import { logAudit } from '@/lib/audit';
import { OAUTH_STATE_COOKIE, OAUTH_COURSE_COOKIE, isValidCourseId } from '@/lib/globauth-oauth';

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

/** 페이지 응답 래퍼(배열 / {data:[]} / {data:{data:[]}})에서 항목 배열을 추출. */
function extractList(json: unknown): unknown[] {
  if (Array.isArray(json)) return json;
  const d = (json as { data?: unknown } | null)?.data;
  if (Array.isArray(d)) return d;
  const dd = (d as { data?: unknown } | null)?.data;
  if (Array.isArray(dd)) return dd;
  return [];
}

/** glob 수강목록(`/my/permission/v3/simple-enrollments`)에서 이 유저의 course_id 집합을 가져온다. */
async function fetchGlobCourseIds(apiEndpoint: string, accessToken: string): Promise<Set<string>> {
  const url = new URL(`${apiEndpoint}/my/permission/v3/simple-enrollments`);
  url.searchParams.set('per_page', '100');
  const res = await fetch(url, { headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' } });
  if (!res.ok) throw new Error(`enrollments fetch failed: ${res.status}`);
  // 주의: page 1(per_page=100)만 조회. 수강 100개 초과 유저는 그 이후 코스가 누락될 수 있음(현재 미페이지네이션).
  const ids = new Set<string>();
  for (const it of extractList(await res.json())) {
    const cid = (it as Record<string, unknown>)['course_id'];
    if (typeof cid === 'string' && cid) ids.add(cid);
  }
  return ids;
}

/**
 * 진입 course_id로 campfire 클래스 입장을 처리한다.
 * 1) glob 수강목록에 실제로 있는지 검증 (URL 조작으로 미수강 코스 가입 차단)
 * 2) Class.id = course_id 존재 확인 (없으면 입장 불가 — 자동 생성 안 함)
 * 3) enrollment 없으면 생성(자동 가입)
 * 입장할 클래스 chat 경로를 반환. 부적격이면 null(홈으로 폴백).
 */
async function resolveEntry(courseId: string, userId: string, enrolledCourseIds: Set<string>, origin: string): Promise<URL | null> {
  if (!enrolledCourseIds.has(courseId)) {
    console.warn(`[oauth:callback] 진입 course_id가 glob 수강목록에 없음 — 자동가입 스킵: ${courseId}`);
    return null;
  }
  const cls = await prisma.class.findUnique({ where: { id: courseId }, select: { id: true } });
  if (!cls) {
    console.warn(`[oauth:callback] course '${courseId}' 해당 Class 없음 — 입장 불가(미개설)`);
    return null;
  }
  await prisma.enrollment.upsert({
    where: { userId_classId: { userId, classId: cls.id } },
    create: { userId, classId: cls.id },
    update: {},
  });
  return new URL(`/c/${cls.id}/chat`, origin);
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
  cookieStore.delete({ name: OAUTH_STATE_COOKIE, path: '/oauth' });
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

    // 진입 course_id가 있으면: glob 수강 검증 → Class 확인 → enrollment 자동가입 → 해당 클래스로.
    // ★ 자동가입 처리 실패(수강 API 장애 등)가 로그인 자체를 막지 않도록 격리 — 실패 시 홈으로만 폴백.
    let dest = new URL('/', req.nextUrl.origin);
    const courseId = cookieStore.get(OAUTH_COURSE_COOKIE)?.value;
    cookieStore.delete({ name: OAUTH_COURSE_COOKIE, path: '/oauth' });
    if (isValidCourseId(courseId)) {
      try {
        const enrolled = await fetchGlobCourseIds(apiEndpoint, accessToken);
        const entry = await resolveEntry(courseId, user.id, enrolled, req.nextUrl.origin);
        if (entry) dest = entry;
      } catch (e) {
        console.warn('[oauth:callback] 자동가입 처리 실패(로그인은 계속):', e instanceof Error ? e.message : e);
      }
    }

    await issueSessionCookie(user);
    await logAudit({ userId: user.id, action: 'SSO_LOGIN', target: PROVIDER, details: isValidCourseId(courseId) ? { courseId } : undefined });

    return NextResponse.redirect(dest);
  } catch (err) {
    console.error('[oauth:callback] 로그인 실패:', err instanceof Error ? err.message : err);
    return NextResponse.redirect(loginUrl);
  }
}
