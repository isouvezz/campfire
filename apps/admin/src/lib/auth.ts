import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { prisma } from './prisma';
import { verifyPassword } from './auth-password';

declare module 'next-auth' {
  interface User { role?: string; sessionVersion?: number; }
  interface Session { user: { id: string; role: string; name?: string | null; email?: string | null } }
}

// JWT type extension handled by callbacks

// admin 세션은 role을 토큰에 동결한다. 비활성화·강등(ADMIN→USER)·삭제된 관리자가 최대
// 30일 admin 권한을 유지하던 문제(H2/L2)를 막기 위해, TTL 주기로 DB를 재확인해
// 자격이 사라지면 세션을 무효화한다.
const ADMIN_CLAIM_TTL_MS = 5 * 60 * 1000;

// IMPORTANT: explicit basePath prevents NEXTAUTH_URL pathname from leaking into NextAuth's
// internal basePath. Without this, AUTH_URL=https://host/admin makes NextAuth derive
// basePath=/admin/api/auth, which fails to match the request path /api/auth/session that
// Next.js delivers (basePath '/admin' is stripped before route handler runs).
// Symptom: GET /admin/api/auth/session returns 400 "Cannot parse action".
const nextAuth = NextAuth({
  basePath: '/api/auth',
  providers: [
    Credentials({
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null;

        const email = credentials.email as string;
        const password = credentials.password as string;

        const user = await prisma.user.findUnique({ where: { email } });

        // 사용자 부재 시에도 bcrypt 비교를 수행해 응답시간을 균일화한다(timing enumeration 방지, M2).
        const valid = await verifyPassword(password, user?.passwordHash);

        // 부재·비활성·비-ADMIN·SSO 전용(비번 없음)·비번 불일치 — 모두 동일하게 거부(존재/역할 비노출).
        if (!user || !user.isActive || user.globalRole !== 'ADMIN' || !user.passwordHash || !valid) {
          return null;
        }

        return { id: user.id, email: user.email, name: user.name, role: user.globalRole, sessionVersion: user.sessionVersion };
      },
    }),
  ],
  session: { strategy: 'jwt' },
  callbacks: {
    authorized({ auth: session, request: { nextUrl } }) {
      // ADMIN 역할만 admin 앱 페이지 접근 허용. web과 동일 AUTH_SECRET·쿠키명을 쓰므로,
      // role 체크 없이 isLoggedIn만 보면 일반 USER의 web 세션 쿠키로 admin 페이지가 열린다.
      const isAdmin = session?.user?.role === 'ADMIN';
      // basePath=/admin: nextUrl.pathname은 basePath 포함 전체 경로
      if (nextUrl.pathname.endsWith('/login')) {
        if (isAdmin) {
          // 신뢰 origin(설정된 NEXTAUTH_URL)으로 리다이렉트 — 요청 Host(nextUrl.origin)는
          // trustHost 환경에서 위조 가능하므로 신뢰하지 않는다(open redirect 방지, M4).
          const base = process.env['NEXTAUTH_URL'] || nextUrl.origin;
          return Response.redirect(new URL('/admin', base));
        }
        return true; // 익명/비-ADMIN은 로그인 페이지 노출(로그인 자체는 authorize에서 ADMIN만 통과)
      }
      return isAdmin; // ADMIN 아니면 차단 → NextAuth가 signIn(/login)으로 리다이렉트
    },
    async jwt({ token, user }) {
      if (user) {
        token['id'] = user.id;
        token['role'] = user.role;
        token['sessionVersion'] = user.sessionVersion;
        token['refreshedAt'] = Date.now();
        return token;
      }
      const id = token['id'] as string | undefined;
      if (id) {
        const refreshedAt = (token['refreshedAt'] as number | undefined) ?? 0;
        if (Date.now() - refreshedAt > ADMIN_CLAIM_TTL_MS) {
          const db = await prisma.user.findUnique({ where: { id }, select: { isActive: true, globalRole: true, sessionVersion: true } });
          // 삭제·비활성·강등(비-ADMIN) → null 반환 → NextAuth가 세션 쿠키 폐기.
          if (!db || !db.isActive || db.globalRole !== 'ADMIN') return null;
          // 비밀번호 변경/리셋으로 세션 버전이 올라 토큰과 불일치 → 무효화(M1).
          const tokenVersion = token['sessionVersion'] as number | undefined;
          if (typeof tokenVersion === 'number' && tokenVersion !== db.sessionVersion) return null;
          token['role'] = db.globalRole;
          token['refreshedAt'] = Date.now();
        }
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) { session.user.id = token['id'] as string; session.user.role = token['role'] as string; }
      return session;
    },
    redirect({ url, baseUrl }) {
      // open redirect 방지(M3) — 상대경로 또는 같은 출처만 허용, 외부/위조 URL은 baseUrl로 폴백.
      if (url.startsWith('/')) return `${baseUrl}${url}`;
      try {
        if (new URL(url).origin === baseUrl) return url;
      } catch {
        // malformed URL — baseUrl로 폴백
      }
      return baseUrl;
    },
  },
  pages: { signIn: '/login' },
});

export const handlers = nextAuth.handlers;
export const signIn: typeof nextAuth.signIn = nextAuth.signIn;
export const signOut: typeof nextAuth.signOut = nextAuth.signOut;
export const auth = nextAuth.auth;
