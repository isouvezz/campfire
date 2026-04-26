import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { compare } from 'bcryptjs';
import { prisma } from './prisma';

declare module 'next-auth' {
  interface User { role?: string; }
  interface Session { user: { id: string; role: string; name?: string | null; email?: string | null } }
}

// JWT type extension handled by callbacks

const nextAuth = NextAuth({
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
      const path = nextUrl.pathname;
      // basePath=/admin 포함 또는 미포함 모두 처리
      if (path === '/login' || path === '/admin/login') {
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
  pages: { signIn: '/admin/login' },
});

export const handlers = nextAuth.handlers;
export const signIn: typeof nextAuth.signIn = nextAuth.signIn;
export const signOut: typeof nextAuth.signOut = nextAuth.signOut;
export const auth = nextAuth.auth;
