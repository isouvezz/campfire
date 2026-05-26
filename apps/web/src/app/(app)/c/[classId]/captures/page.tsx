import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { canViewCaptures } from '@/lib/capture-access';
import { CaptureMonitor } from '@/features/captures/components/CaptureMonitor';

export default async function CapturesPage({ params }: { params: Promise<{ classId: string }> }) {
  const { classId } = await params;
  const session = await auth();
  if (!session?.user) redirect('/login');
  if (!(await canViewCaptures(session.user, classId))) redirect(`/c/${classId}/chat`);

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-12 items-center border-b border-[#202225] px-4 text-sm font-semibold text-white">📸 캡쳐 모니터링</div>
      <div className="min-h-0 flex-1">
        <CaptureMonitor
          baseUrl={`/api/v1/classes/${classId}/captures`}
          downloadUrl={`/api/v1/classes/${classId}/captures/download`}
        />
      </div>
    </div>
  );
}
