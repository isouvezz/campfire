import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { AdminSidebar } from '@/components/AdminSidebar';
import { Breadcrumb } from '@/components/Breadcrumb';
import { LoadTestClient } from './_components/LoadTestClient';

export const dynamic = 'force-dynamic';

export default async function LoadTestPage() {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') redirect('/login');

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="load-test" />
      <main className="flex-1 overflow-x-auto">
        <Breadcrumb items={[{ label: '부하 테스트' }]} />
        <div className="p-6 space-y-6">
          <h1 className="text-2xl font-bold">부하 테스트</h1>
          <LoadTestClient />
        </div>
      </main>
    </div>
  );
}
