import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { prisma } from './prisma';
import { verifyPassword } from './auth-password';
import { resolveJwtClaims } from './auth-claims';
import './auth.types';

const nextAuth = NextAuth({
  // 리버스 프록시(nginx) 뒤에서 요청 Host(현재 도메인)를 신뢰해 리다이렉트 base로 사용.
  // 미설정 시 NEXTAUTH_URL(=APP_URL) 고정값으로 리다이렉트되어 도메인 대신 IP로 튕기던 문제 방지.
  trustHost: true,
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

        // 사용자 부재 시에도 bcrypt 비교를 수행해 응답시간을 균일화한다(timing enumeration 방지, M2).
        const isPasswordValid = await verifyPassword(password, user?.passwordHash);

        // 부재·비활성·SSO 전용(비번 없음)·비번 불일치 — 모두 동일하게 거부(존재 여부 비노출).
        if (!user || !user.isActive || !user.passwordHash || !isPasswordValid) {
          return null;
        }

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.globalRole,
          sessionVersion: user.sessionVersion,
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
        // 이미 로그인 상태로 /login 진입 시 앱 진입점(/c)으로. (루트 /는 공개 랜딩이 됨)
        if (isLoggedIn) return Response.redirect(new URL('/c', nextUrl));
        return true;
      }
      if (!isLoggedIn) return false; // NextAuth redirects to pages.signIn
      return true;
    },
    async jwt({ token, user }) {
      // name·role을 DB와 TTL(5분) 주기로 재동기화 — 표시이름/권한 변경이 재로그인 없이
      // 세션에 반영되게. 로직은 auth-claims.ts(단위테스트)로 분리.
      const claims = await resolveJwtClaims(
        {
          id: token['id'] as string | undefined,
          role: token['role'] as string | undefined,
          name: token['name'] as string | null | undefined,
          refreshedAt: token['refreshedAt'] as number | undefined,
          sessionVersion: token['sessionVersion'] as number | undefined,
        },
        user?.id ? { id: user.id, role: user.role, name: user.name, sessionVersion: user.sessionVersion } : undefined,
        Date.now(),
        (id) => prisma.user.findUnique({ where: { id }, select: { name: true, globalRole: true, isActive: true, sessionVersion: true } }),
      );
      // 삭제·비활성·세션버전 불일치(비번 변경): null 반환 → NextAuth가 세션 쿠키를 폐기(H2/M1).
      if (claims === null) return null;
      token['id'] = claims.id;
      token['role'] = claims.role;
      token['name'] = claims.name;
      token['refreshedAt'] = claims.refreshedAt;
      token['sessionVersion'] = claims.sessionVersion;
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
    redirect({ url, baseUrl }) {
      // open redirect 방지(M3) — 클라이언트가 보낸 callbackUrl을 서버에서도 검증.
      // 상대경로(/...) 또는 같은 출처만 허용하고, 외부/위조 URL은 baseUrl로 폴백한다.
      if (url.startsWith('/')) return `${baseUrl}${url}`;
      try {
        if (new URL(url).origin === baseUrl) return url;
      } catch {
        // malformed URL — baseUrl로 폴백
      }
      return baseUrl;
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
