// admin 앱 페이지 접근 게이트. 이 미들웨어가 있어야 auth.ts의 authorized() 콜백이 실제
// 페이지 탐색마다 실행된다(없으면 콜백이 호출되지 않아 비-ADMIN도 페이지 렌더됨 — C1).
// authorized()가 ADMIN이 아니면 false 반환 → NextAuth가 signIn(/login)으로 리다이렉트.
export { auth as default } from '@/lib/auth';

export const config = {
  // basePath '/admin'가 prepend되면 '/((?!...).*)'는 루트 '/admin'(내부 '/')를 못 잡으므로
  // '/'를 명시 추가(→ '/admin' 매칭). api(admin API·NextAuth)·정적 자원은 제외.
  matcher: ['/', '/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
