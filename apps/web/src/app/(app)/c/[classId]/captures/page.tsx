import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { canViewCaptures } from '@/lib/capture-access';

// UI는 AppShell이 pathname을 읽어 CaptureMonitor를 렌더한다. 이 page는 서버사이드 접근 게이트 전용.
export default async function CapturesPage({ params }: { params: Promise<{ classId: string }> }) {
  const { classId } = await params;
  const session = await auth();
  if (!session?.user) redirect('/login');
  if (!(await canViewCaptures(session.user, classId))) redirect(`/c/${classId}/chat`);
  return null;
}
