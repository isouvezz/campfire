import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canAccessMonitorClips } from '@/lib/monitor-clip-access';

/**
 * 대기(PENDING) 모니터 클립 삭제 — 무응답 타임아웃 시 매니저 클라가 호출해 목록에서 즉시 제거.
 * 요청자 본인 또는 클래스 매니저만. 완료된 클립(파일 보유)은 보호하기 위해 PENDING만 삭제.
 */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { id } = await params;
  const row = await prisma.monitorClip.findUnique({
    where: { id },
    select: { requestedById: true, classId: true },
  });
  if (!row) {
    return NextResponse.json({ data: { deleted: false } }, { status: 200 }); // 이미 없음 — 멱등
  }
  const allowed = row.requestedById === session.user.id
    || await canAccessMonitorClips({ id: session.user.id, role: session.user.role }, row.classId);
  if (!allowed) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'no access' } }, { status: 403 });
  }
  const result = await prisma.monitorClip.deleteMany({ where: { id, status: 'PENDING' } });
  return NextResponse.json({ data: { deleted: result.count > 0 } }, { status: 200 });
}
