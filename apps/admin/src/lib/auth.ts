import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { compare } from 'bcryptjs';
import { prisma } from './prisma';

declare module 'next-auth' {
  interface User { role?: string; }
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
        if (!user) return null;

        // 비활성/정지 계정 차단
        if (!user.isActive) return null;

        // 관리자만 로그인 허용
        if (user.globalRole !== 'ADMIN') return null;

        // 외부(SSO) 전용 계정 — 자체 비밀번호 없음. password 로그인 불가.
        if (!user.passwordHash) return null;

        const valid = await compare(password, user.passwordHash);
        if (!valid) return null;

        return { id: user.id, email: user.email, name: user.name, role: user.globalRole };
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
        if (isAdmin) return Response.redirect(new URL('/admin', nextUrl.origin));
        return true; // 익명/비-ADMIN은 로그인 페이지 노출(로그인 자체는 authorize에서 ADMIN만 통과)
      }
      return isAdmin; // ADMIN 아니면 차단 → NextAuth가 signIn(/login)으로 리다이렉트
    },
    async jwt({ token, user }) {
      if (user) {
        token['id'] = user.id;
        token['role'] = user.role;
        token['refreshedAt'] = Date.now();
        return token;
      }
      const id = token['id'] as string | undefined;
      if (id) {
        const refreshedAt = (token['refreshedAt'] as number | undefined) ?? 0;
        if (Date.now() - refreshedAt > ADMIN_CLAIM_TTL_MS) {
          const db = await prisma.user.findUnique({ where: { id }, select: { isActive: true, globalRole: true } });
          // 삭제·비활성·강등(비-ADMIN) → null 반환 → NextAuth가 세션 쿠키 폐기.
          if (!db || !db.isActive || db.globalRole !== 'ADMIN') return null;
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
  },
  pages: { signIn: '/login' },
});

export const handlers = nextAuth.handlers;
export const signIn: typeof nextAuth.signIn = nextAuth.signIn;
export const signOut: typeof nextAuth.signOut = nextAuth.signOut;
export const auth = nextAuth.auth;
