import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { isMaintenanceMode } from '@/lib/system-settings';
import { LAST_CLASS_COOKIE, LAST_CHANNEL_COOKIE, extractClassIdFromPath, extractChannelIdFromPath } from '@/lib/last-class';

export const runtime = 'nodejs';

export default auth(async (req) => {
  const { nextUrl } = req;
  const session = req.auth;

  // /, /maintenance, /login, /api, /sso, /oauth, /join, /terms 은 항상 접근 허용
  // (/ 는 공개 소개/랜딩 페이지 — 미인증 노출. 앱 진입은 /c가 담당하며 (app)/layout이 가드.
  //  /sso/*는 외부 SSO 핸드오프 진입점, /oauth/*는 glob-auth OAuth 진입·콜백, /join/*은 초대 링크
  //  랜딩 — 미인증 사용자가 계정 없이 들어와 로그인·가입·합류하는 진입점이므로 auth 가드에서 제외.
  //  state/토큰으로 자체 게이트됨. /terms는 초대 가입(미인증) 전 약관 열람 + 스토어 심사용이라 공개.)
  //  공개 페이지(랜딩/로그인/조인)에 쓰이는 브랜드 정적 에셋(로고·favicon)은 미인증 노출 필수 —
  //  matcher가 /public 일반 파일을 거르지 않아 여기서 명시 허용. (uploads 등은 계속 게이트 유지하려고
  //  확장자 일괄 제외 대신 화이트리스트로 좁힘.)
  const PUBLIC_ASSETS = new Set(['/likelion_kor_logo_renew.svg', '/favicon.svg']);
  const path = nextUrl.pathname;
  // /account/delete: 앱 심사용 회원탈퇴 — 미인증도 삭제 안내 노출 필요(Google Play 요건). 실제 삭제 API는 세션 가드.
  if (path === '/' || path === '/maintenance' || path === '/login' || path === '/terms' || path === '/account/delete' || PUBLIC_ASSETS.has(path) || path.startsWith('/opengraph-image') || path.startsWith('/api') || path.startsWith('/sso') || path.startsWith('/oauth') || path.startsWith('/join')) {
    return; // NextAuth의 기본 처리에 위임 (/opengraph-image: 공개 OG 이미지 — 크롤러 접근 허용)
  }

  // 비인증 → /login 리다이렉트 (원래 경로를 callbackUrl로 보존해 로그인 후 복귀)
  if (!session?.user) {
    const loginUrl = new URL('/login', nextUrl);
    const callbackUrl = nextUrl.pathname + nextUrl.search;
    if (callbackUrl !== '/') {
      loginUrl.searchParams.set('callbackUrl', callbackUrl);
    }
    return NextResponse.redirect(loginUrl);
  }

  // 인증된 사용자: 유지보수 모드 체크
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const maintenance = await isMaintenanceMode();
    if (maintenance) {
      return NextResponse.redirect(new URL('/maintenance', nextUrl));
    }
  }

  // 정상 통과 — `/c/{classId}/*` 진입이면 마지막 방문 클래스 쿠키 갱신(다음 접속 시 그 클래스로 복귀).
  const classId = extractClassIdFromPath(path);
  if (classId) {
    const res = NextResponse.next();
    const cookieOpts = {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: true,
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
    };
    res.cookies.set(LAST_CLASS_COOKIE, classId, cookieOpts);
    // 채팅 채널 경로면 마지막 채널도 기록(다음 접속 시 그 채널로 복귀). 비-chat 경로는 유지(덮어쓰지 않음).
    const channelId = extractChannelIdFromPath(path);
    if (channelId) {
      res.cookies.set(LAST_CHANNEL_COOKIE, channelId, cookieOpts);
    }
    return res;
  }
  return;
});

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
