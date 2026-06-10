import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { emitMonitorClipReady } from '@/lib/socket-emitter';

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { id } = await params;
  const row = await prisma.monitorClip.findUnique({
    where: { id }, select: { id: true, userId: true, requestedById: true, status: true },
  });
  if (!row || row.userId !== session.user.id) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'no matching request' } }, { status: 403 });
  }
  if (row.status === 'PENDING') {
    await prisma.monitorClip.update({ where: { id: row.id }, data: { status: 'CAMERA_OFF' } });
    void emitMonitorClipReady(row.requestedById, { requestId: row.id, status: 'CAMERA_OFF' });
  }
  return NextResponse.json({ data: { ok: true } }, { status: 200 });
}
