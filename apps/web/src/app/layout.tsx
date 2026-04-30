import type { Metadata, Viewport } from 'next';
import { SessionProvider } from '@/components/providers/SessionProvider';
import { ToastProvider } from '@/components/ui/Toast';
import { auth } from '@/lib/auth';
import './globals.css';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: {
    default: 'Campfire',
    template: '%s | Campfire',
  },
  description: '멋쟁이사자처럼 내부 교육 플랫폼 — 채팅, 화상, 음성을 하나로',
  icons: {
    icon: '/favicon.svg',
  },
  openGraph: {
    title: 'Campfire',
    description: '멋쟁이사자처럼 내부 교육 플랫폼',
    type: 'website',
    siteName: 'Campfire',
  },
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // server-side에서 세션을 한 번 가져와서 SessionProvider에 전달.
  // 이렇게 하면 client useSession()이 hydration 시점부터 정상 status로 시작 (race 없음).
  const session = await auth();
  return (
    <html lang="ko">
      <body>
        {/* 스킵 네비게이션 */}
        <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[200] focus:rounded focus:bg-orange-600 focus:px-4 focus:py-2 focus:text-white">
          본문으로 건너뛰기
        </a>
        <SessionProvider session={session}>
          <ToastProvider>{children}</ToastProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
