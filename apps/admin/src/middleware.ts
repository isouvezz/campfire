// admin 앱 페이지 접근 게이트. 이 미들웨어가 있어야 auth.ts의 authorized() 콜백이 실제
// 페이지 탐색마다 실행된다(없으면 콜백이 호출되지 않아 비-ADMIN도 페이지 렌더됨 — C1).
// authorized()가 ADMIN이 아니면 false 반환 → NextAuth가 signIn(/login)으로 리다이렉트.
export { auth as default } from '@/lib/auth';

// Node 런타임 강제 — jwt 콜백이 prisma로 세션 재검증(삭제·비활성·강등 무효화)을 하므로
// Edge 런타임에선 PrismaClientValidationError로 모든 admin 페이지가 로그인으로 튕긴다.
// web/middleware.ts와 동일 패턴.
export const runtime = 'nodejs';

export const config = {
  // basePath '/admin'가 prepend되면 '/((?!...).*)'는 루트 '/admin'(내부 '/')를 못 잡으므로
  // '/'를 명시 추가(→ '/admin' 매칭). api(admin API·NextAuth)·정적 자원은 제외.
  matcher: ['/', '/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
