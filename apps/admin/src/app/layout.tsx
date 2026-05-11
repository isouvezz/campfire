import type { Metadata, Viewport } from 'next';
import { SessionProvider } from 'next-auth/react';
import { ToastProvider } from '@/components/Toast';
import { getSiteName } from '@/lib/system-settings';
import './globals.css';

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
