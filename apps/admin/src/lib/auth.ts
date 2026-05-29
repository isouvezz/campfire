import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { compare } from 'bcryptjs';
import { prisma } from './prisma';

declare module 'next-auth' {
  interface User { role?: string; }
  interface Session { user: { id: string; role: string; name?: string | null; email?: string | null } }
}

// JWT type extension handled by callbacks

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
      const isLoggedIn = !!session?.user;
      // basePath=/admin: nextUrl.pathname은 basePath 포함 전체 경로
      if (nextUrl.pathname.endsWith('/login')) {
        if (isLoggedIn) return Response.redirect(new URL('/admin', nextUrl.origin));
        return true;
      }
      if (!isLoggedIn) return false;
      return true;
    },
    jwt({ token, user }) {
      if (user) { token['id'] = user.id; token['role'] = user.role; }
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
