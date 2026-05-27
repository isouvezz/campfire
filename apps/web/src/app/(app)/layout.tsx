import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { AppShell } from '@/components/layout/AppShell';

export default async function ChatLayout({ children }: { children: React.ReactNode }) {
  // server-side에서 세션 검증. 없으면 즉시 /login redirect — client에서 race 없음.
  const session = await auth();
  if (!session?.user?.id) {
    redirect('/login');
  }
  // children은 빈 page — AppShell이 useParams()로 URL을 직접 읽음
  // Suspense boundary required for useSearchParams() inside AppShell (Next.js 14 App Router)
  return (
    <>
      <Suspense fallback={null}>
        <AppShell />
      </Suspense>
      <div className="hidden">{children}</div>
    </>
  );
}
