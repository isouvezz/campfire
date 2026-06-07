import { auth } from '@/lib/auth';
import { Landing } from './_landing/Landing';

/**
 * 루트 `/` — 공개 소개/랜딩 페이지(히어로 1뷰).
 * 앱 진입(첫 클래스→첫 채널) 로직은 `/c`(app/(app)/c/page.tsx)로 이전됨.
 * 로그인 여부만 server에서 읽어 헤더 버튼(로그인 ↔ 앱 열기)을 적응시킨다.
 */
export default async function Home() {
  const session = await auth();
  return <Landing isLoggedIn={!!session?.user} />;
}
