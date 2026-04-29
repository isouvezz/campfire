import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { compare } from 'bcryptjs';
import { prisma } from './prisma';
import './auth.types';

const nextAuth = NextAuth({
  providers: [
    Credentials({
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          return null;
        }

        const email = credentials.email as string;
        const password = credentials.password as string;

        const user = await prisma.user.findUnique({
          where: { email },
        });

        if (!user) {
          return null;
        }

        const isPasswordValid = await compare(password, user.passwordHash);

        if (!isPasswordValid) {
          return null;
        }

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.globalRole,
        };
      },
    }),
  ],
  session: {
    strategy: 'jwt',
  },
  callbacks: {
    authorized({ auth: session, request: { nextUrl } }) {
      const isLoggedIn = !!session?.user;
      const isOnLogin = nextUrl.pathname === '/login';

      if (isOnLogin) {
        if (isLoggedIn) return Response.redirect(new URL('/', nextUrl));
        return true;
      }
      if (!isLoggedIn) return false; // NextAuth redirects to pages.signIn
      return true;
    },
    async jwt({ token, user }) {
      if (user) {
        token['id'] = user.id;
        token['role'] = user.role;
        token['name'] = user.name;
      }
      // 기존 token에 name이 없는 백워드 호환 — 한 번 DB에서 채워두면 이후 캐시
      if (token['id'] && !token['name']) {
        const dbUser = await prisma.user.findUnique({
          where: { id: token['id'] as string },
          select: { name: true, globalRole: true },
        });
        if (dbUser) {
          token['name'] = dbUser.name;
          if (!token['role']) token['role'] = dbUser.globalRole;
        }
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token['id'] as string;
        session.user.role = token['role'] as string;
        session.user.name = token['name'] as string;
      }
      return session;
    },
  },
  pages: {
    signIn: '/login',
  },
});

export const handlers = nextAuth.handlers;
export const signIn: typeof nextAuth.signIn = nextAuth.signIn;
export const signOut: typeof nextAuth.signOut = nextAuth.signOut;
export const auth = nextAuth.auth;
