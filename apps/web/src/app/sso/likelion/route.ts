import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { verifyLikelionToken } from '@/lib/sso/handoff-token';
import { consumeJti, getRedisJtiStore } from '@/lib/sso/jti-store';
import { resolveExternalLogin, type ResolveDeps } from '@/lib/sso/resolve-external-login';
import { issueSessionCookie } from '@/lib/session-cookie';
import { logAudit } from '@/lib/audit';

const JTI_TTL_SEC = 120; // 토큰 exp(60s)보다 길게 — 만료 전 재사용 차단

const prismaDeps: ResolveDeps = {
  findIdentity: (provider, externalId) =>
    prisma.externalIdentity.findUnique({
      where: { provider_externalId: { provider, externalId } },
      select: { userId: true },
    }),
  findUserById: (id) =>
    prisma.user
      .findUnique({ where: { id }, select: { id: true, name: true, email: true, globalRole: true } })
      .then((u) => (u ? { id: u.id, name: u.name, email: u.email, role: u.globalRole } : null)),
  findUserByEmail: (email) =>
    prisma.user
      .findUnique({ where: { email }, select: { id: true, name: true, email: true, globalRole: true } })
      .then((u) => (u ? { id: u.id, name: u.name, email: u.email, role: u.globalRole } : null)),
  createUserWithIdentity: (provider, externalId, data) =>
    prisma.user
      .create({
        data: { email: data.email, name: data.name, externalIdentities: { create: { provider, externalId } } },
        select: { id: true, name: true, email: true, globalRole: true },
      })
      .then((u) => ({ id: u.id, name: u.name, email: u.email, role: u.globalRole })),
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
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (!host) return req.nextUrl.origin;
  const proto = req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol.replace(':', '');
  return `${proto}://${host}`;
}

export async function GET(req: NextRequest) {
  const origin = publicOrigin(req);
  const loginUrl = new URL('/login?error=sso', origin);
  const token = req.nextUrl.searchParams.get('t');

  if (!token) return NextResponse.redirect(loginUrl);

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
    if (!(await consumeJti(store, claims.jti, JTI_TTL_SEC))) {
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

    const dest = classId ? new URL(`/c/${classId}`, origin) : new URL('/', origin);
    return NextResponse.redirect(dest);
  } catch (err) {
    console.error('[sso:likelion] unexpected error:', err);
    return NextResponse.redirect(loginUrl);
  }
}
