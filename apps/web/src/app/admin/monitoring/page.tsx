import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { MonitoringClient } from './MonitoringClient';

/**
 * /admin/monitoring — Phase 4b Task 14.
 *
 * ADMIN 전용 실시간 동접 모니터링 페이지. Server-side에서 권한 검증 후
 * 클라이언트 컴포넌트로 위임 (30s polling).
 */
export default async function MonitoringPage() {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    redirect('/');
  }
  return <MonitoringClient />;
}
