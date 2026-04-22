import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Campfire',
  description: '멋쟁이사자처럼 내부 교육 플랫폼',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
