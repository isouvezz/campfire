import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { SessionProvider } from '@/components/providers/SessionProvider';
import { ThemeProvider } from '@/components/providers/ThemeProvider';
import { ToastProvider } from '@/components/ui/Toast';
import { ClientDiagnostics } from '@/components/ClientDiagnostics';
import { DesktopTitleBar } from '@/components/layout/DesktopTitleBar';
import { auth } from '@/lib/auth';
import { getSiteName } from '@/lib/system-settings';
import './globals.css';

const pretendard = localFont({
  // 한글 전체(11,172자) 포함 Full Variable. 이전 Std 서브셋(woff2)은 한글 글리프가 0개라
  // 한글이 OS 폴백(Windows=Malgun Gothic)으로 렌더돼 "폰트 미적용"처럼 보이던 문제 해결.
  src: './fonts/PretendardVariable.woff2',
  display: 'swap',
  weight: '100 900',
  variable: '--font-pretendard',
  fallback: ['system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Apple SD Gothic Neo', 'Malgun Gothic', 'sans-serif'],
  adjustFontFallback: 'Arial',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export async function generateMetadata(): Promise<Metadata> {
  const siteName = await getSiteName();
  return {
    title: {
      default: siteName,
      template: `%s | ${siteName}`,
    },
    description: '멋쟁이사자처럼 내부 교육 플랫폼 — 채팅, 강의, 음성을 하나로',
    icons: {
      icon: '/favicon.svg',
    },
    openGraph: {
      title: siteName,
      description: '멋쟁이사자처럼 내부 교육 플랫폼',
      type: 'website',
      siteName,
    },
  };
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // server-side에서 세션을 한 번 가져와서 SessionProvider에 전달.
  // 이렇게 하면 client useSession()이 hydration 시점부터 정상 status로 시작 (race 없음).
  const session = await auth();
  return (
    <html lang="ko" className={pretendard.variable} suppressHydrationWarning>
      <body className="font-sans">
        {/* 데스크톱(Electron) 셸 전용 커스텀 타이틀바 — 브라우저에선 null */}
        <DesktopTitleBar />
        {/* 스킵 네비게이션 */}
        <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[200] focus:rounded focus:bg-orange-600 focus:px-4 focus:py-2 focus:text-white">
          본문으로 건너뛰기
        </a>
        <SessionProvider session={session}>
          <ThemeProvider>
            <ClientDiagnostics />
            <ToastProvider>{children}</ToastProvider>
          </ThemeProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
