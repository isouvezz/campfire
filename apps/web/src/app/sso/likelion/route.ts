import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { verifyLikelionToken, HandoffTokenError } from '@/lib/sso/handoff-token';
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
  createUser: (data) =>
    prisma.user
      .create({ data: { email: data.email, name: data.name } })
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

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('t');
  const loginUrl = new URL('/login?error=sso', req.nextUrl.origin);

  if (!token) return NextResponse.redirect(loginUrl);

  let claims;
  try {
    claims = verifyLikelionToken(token, env.sso.likelionSecret(), Date.now());
  } catch (err) {
    if (err instanceof HandoffTokenError) {
      console.warn('[sso:likelion] token rejected:', err.message);
      return NextResponse.redirect(loginUrl);
    }
    throw err;
  }

  // jti 1회용 소비 — 재사용 공격 차단
  const store = await getRedisJtiStore();
  if (!(await consumeJti(store, claims.jti, JTI_TTL_SEC))) {
    console.warn('[sso:likelion] jti reuse blocked:', claims.jti);
    return NextResponse.redirect(loginUrl);
  }

  const user = await resolveExternalLogin(
    {
      provider: 'LIKELION',
      externalId: claims.sub,
      email: claims.email,
      name: claims.name,
      classId: claims.classId,
    },
    prismaDeps,
  );

  await issueSessionCookie(user);
  await logAudit({ userId: user.id, action: 'SSO_LOGIN', target: 'LIKELION', details: { classId: claims.classId } });

  const dest = claims.classId
    ? new URL(`/c/${claims.classId}`, req.nextUrl.origin)
    : new URL('/', req.nextUrl.origin);
  return NextResponse.redirect(dest);
}
