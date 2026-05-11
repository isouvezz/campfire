import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { isMaintenanceMode } from '@/lib/system-settings';

export const runtime = 'nodejs';

export default auth(async (req) => {
  const { nextUrl } = req;
  const session = req.auth;

  // /maintenance, /login, /api 는 항상 접근 허용
  const path = nextUrl.pathname;
  if (path === '/maintenance' || path === '/login' || path.startsWith('/api')) {
    return; // NextAuth의 기본 처리에 위임
  }

  // 비인증 → NextAuth가 /login 리다이렉트
  if (!session?.user) {
    return; // 기존 auth() 로직 (authorized callback)이 redirect
  }

  // 인증된 사용자: 유지보수 모드 체크
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const maintenance = await isMaintenanceMode();
    if (maintenance) {
      return NextResponse.redirect(new URL('/maintenance', nextUrl));
    }
  }

  // 정상 통과
  return;
});

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
