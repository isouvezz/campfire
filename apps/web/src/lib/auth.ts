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
    jwt({ token, user }) {
      if (user) {
        token['id'] = user.id;
        token['role'] = user.role;
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token['id'] as string;
        session.user.role = token['role'] as string;
      }
      return session;
    },
  },
  pages: {
    signIn: '/login',
  },
});

export const handlers: typeof nextAuth.handlers = nextAuth.handlers;
// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
export const signIn: Function = nextAuth.signIn;
// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
export const signOut: Function = nextAuth.signOut;
export const auth: typeof nextAuth.auth = nextAuth.auth;
