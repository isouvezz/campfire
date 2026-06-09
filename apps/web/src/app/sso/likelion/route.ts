import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { verifyLikelionToken } from '@/lib/sso/handoff-token';
import { consumeJti, getRedisJtiStore } from '@/lib/sso/jti-store';
import { resolveExternalLogin, type ResolveDeps } from '@/lib/sso/resolve-external-login';
import { issueSessionCookie } from '@/lib/session-cookie';
import { logAudit } from '@/lib/audit';

/** jti 키를 토큰 만료보다 이만큼 더 살려둔다(시계 오차 여유). jti TTL은 토큰 exp 기반으로 산출. */
const JTI_TTL_GRACE_SEC = 30;
/** ?t= 토큰 최대 길이(과대 입력으로 인한 jwt.verify CPU 낭비 차단). */
const MAX_TOKEN_LEN = 4096;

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
  upsertEnrollment: async (userId, classId) => {
    await prisma.enrollment.upsert({
      where: { userId_classId: { userId, classId } },
      create: { userId, classId },
      update: {},
    });
  },
};

/**
 * 리버스 프록시(nginx) 뒤에서 공개 도메인 origin을 구한다.
 * plain route handler의 req.nextUrl.origin은 내부 컨테이너 호스트(예: container-id:3000)라
 * 그대로 리다이렉트하면 브라우저가 따라갈 수 없다. NextAuth(trustHost)와 동일하게
 * forwarded 헤더를 신뢰한다.
 */
function publicOrigin(req: NextRequest): string {
  // 신뢰된 설정값(NEXTAUTH_URL)을 우선 사용 — 클라이언트가 위조 가능한 x-forwarded-host로
  // 리다이렉트 대상을 외부 도메인으로 조작(open redirect)하는 것을 차단한다.
  const configured = env.auth.nextauthUrl;
  if (configured.startsWith('http')) {
    try {
      return new URL(configured).origin;
    } catch {
      /* 설정값이 깨졌으면 아래 폴백 */
    }
  }
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (!host) return req.nextUrl.origin;
  const proto = req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol.replace(':', '');
  return `${proto}://${host}`;
}

export async function GET(req: NextRequest) {
  const origin = publicOrigin(req);
  const loginUrl = new URL('/login?error=sso', origin);
  // 부트캠프가 공유키로 서명해 보낸 핸드오프 JWT — ?t=<JWT>
  const token = req.nextUrl.searchParams.get('t');

  if (!token || token.length > MAX_TOKEN_LEN) return NextResponse.redirect(loginUrl);

  // 시크릿 미설정 = 기능 dormant. 500 대신 graceful 리다이렉트.
  let secret: string;
  try {
    secret = env.sso.likelionSecret();
  } catch {
    console.warn('[sso:likelion] LIKELION_SSO_SECRET 미설정 — dormant, 로그인으로 리다이렉트');
    return NextResponse.redirect(loginUrl);
  }

  // 토큰 검증 실패(서명·만료·형식·필수claim) → 사유는 로깅, 사용자는 로그인으로.
  let claims;
  try {
    claims = verifyLikelionToken(token, secret, Date.now());
  } catch (err) {
    console.warn('[sso:likelion] token rejected:', err instanceof Error ? err.message : err);
    return NextResponse.redirect(loginUrl);
  }

  // 검증 이후의 모든 예기치 못한 오류(Redis 장애, DB 오류 등)는 fail-closed로 로그인 리다이렉트.
  try {
    // jti 1회용 소비 — 재사용 공격 차단. Redis 장애 시에도 throw → 아래 catch에서 fail-closed.
    const store = await getRedisJtiStore();
    // jti 키 TTL을 토큰 exp 기반으로 산출 — 토큰이 살아있는 동안 jti도 항상 살아있게 해
    // (issuer가 exp를 바꿔도) 만료 전 재사용 창이 열리지 않도록 한다.
    const jtiTtlSec = Math.max(claims.exp - Math.floor(Date.now() / 1000) + JTI_TTL_GRACE_SEC, JTI_TTL_GRACE_SEC);
    if (!(await consumeJti(store, claims.jti, jtiTtlSec))) {
      console.warn('[sso:likelion] jti reuse blocked:', claims.jti);
      return NextResponse.redirect(loginUrl);
    }

    // classId 유효성 검사 — 존재하지 않는 class면 수강등록을 건너뛰고 홈으로(로그인은 성공).
    let classId = claims.classId;
    if (classId) {
      const cls = await prisma.class.findUnique({ where: { id: classId }, select: { id: true } });
      if (!cls) {
        console.warn('[sso:likelion] 알 수 없는 classId — 수강등록 생략:', classId);
        classId = undefined;
      }
    }

    const user = await resolveExternalLogin(
      { provider: 'LIKELION', externalId: claims.sub, email: claims.email, name: claims.name, classId },
      prismaDeps,
    );

    await issueSessionCookie(user);
    await logAudit({ userId: user.id, action: 'SSO_LOGIN', target: 'LIKELION', details: { classId } });

    const dest = classId ? new URL(`/c/${classId}`, origin) : new URL('/c', origin);
    return NextResponse.redirect(dest);
  } catch (err) {
    console.error('[sso:likelion] unexpected error:', err);
    return NextResponse.redirect(loginUrl);
  }
}
