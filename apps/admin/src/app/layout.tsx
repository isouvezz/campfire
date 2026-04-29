import type { Metadata, Viewport } from 'next';
import { SessionProvider } from 'next-auth/react';
import { ToastProvider } from '@/components/Toast';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Campfire Admin', template: '%s | Campfire Admin' },
  description: 'Campfire 교육 플랫폼 관리자 대시보드',
  robots: 'noindex, nofollow',
};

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
