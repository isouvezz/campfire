'use client';

import { useSession } from 'next-auth/react';
import { AppShell } from '@/components/layout/AppShell';

export default function ChatLayout({ children }: { children: React.ReactNode }) {
  // session이 채워지기 전까지는 채팅 UI를 mount하지 않음 — 모든 chat hook이 정상 currentUser를 갖고 시작
  const { status, data: session } = useSession();

  if (status === 'loading' || !session?.user?.id) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#1e1f22]">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-700 border-t-orange-500" />
          <p className="text-sm text-zinc-500">불러오는 중...</p>
        </div>
      </div>
    );
  }

  // children은 빈 page — AppShell이 useParams()로 URL을 직접 읽음
  return (
    <>
      <AppShell />
      <div className="hidden">{children}</div>
    </>
  );
}
