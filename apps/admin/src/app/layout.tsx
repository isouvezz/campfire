import type { Metadata, Viewport } from 'next';
import { SessionProvider } from 'next-auth/react';
import { ToastProvider } from '@/components/Toast';
import { getSiteName } from '@/lib/system-settings';
import './globals.css';

// admin 전 페이지를 동적 렌더로 강제 — 정적 prerender + s-maxage 캐시가 nginx에서 미들웨어를
// 우회해 비-ADMIN에게 대시보드 셸이 노출되던 문제(C1) 차단. 매 요청이 미들웨어 게이트를 거친다.
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const siteName = await getSiteName();
  return {
    title: { default: `${siteName} Admin`, template: `%s | ${siteName} Admin` },
    description: `${siteName} 교육 플랫폼 관리자 대시보드`,
    robots: 'noindex, nofollow',
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body className="bg-zinc-950 text-white antialiased">
        <SessionProvider basePath="/admin/api/auth">
          <ToastProvider>{children}</ToastProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
