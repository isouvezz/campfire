import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { getRoomServiceClient } from '@/lib/livekit';
import { isLectureModerator } from '@campfire/shared';
import { parseUserId } from '@/lib/livekit-identity';

/**
 * LiveKit 강의 룸에서 본인(자기 모든 디바이스) 제외 전원 강제 퇴장.
 * 강사·관리자 권한만 호출 가능.
 *
 * 본인 식별: parseUserId(identity) === session.user.id (publisher + viewer 모든 디바이스 보존)
 */
export const POST = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const body = (await req.json()) as { classId?: string; roomName?: string };
  if (!body.classId || !body.roomName) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'classId and roomName required' } }, { status: 400 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: body.classId } },
  });
  const isAdmin = session.user.role === 'ADMIN';
  const isInstructor = isLectureModerator(enrollment?.role);
  if (!isAdmin && !isInstructor) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Instructor only' } }, { status: 403 });
  }

  const client = getRoomServiceClient();
  const participants = await client.listParticipants(body.roomName);

  const removeOps: Promise<boolean>[] = [];
  for (const p of participants) {
    // 본인 모든 device(publisher + viewer) 보존
    if (parseUserId(p.identity) === session.user.id) continue;
    removeOps.push(
      client.removeParticipant(body.roomName, p.identity)
        .then(() => true)
        .catch((err: unknown) => {
          console.error('removeParticipant failed:', p.identity, err);
          return false;
        }),
    );
  }
  const results = await Promise.all(removeOps);
  const removed = results.filter(Boolean).length;
  const attempted = results.length;
  const ok = attempted === 0 || removed === attempted;

  const { logAudit } = await import('@/lib/audit');
  await logAudit({
    userId: session.user.id,
    action: 'VIDEO_REMOVE_ALL',
    target: body.roomName,
    details: { removedCount: removed, attempted, partialFailure: !ok },
  });

  return NextResponse.json({ data: { ok, removedCount: removed, attemptedCount: attempted } });
});
