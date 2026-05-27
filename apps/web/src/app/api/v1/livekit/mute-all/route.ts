import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { getRoomServiceClient } from '@/lib/livekit';
import { TrackSource } from 'livekit-server-sdk';
import { isLectureModerator } from '@campfire/shared';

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

  const muteOps: Promise<boolean>[] = [];
  for (const p of participants) {
    if (p.identity === session.user.id) continue;
    for (const track of p.tracks) {
      if (track.source !== TrackSource.MICROPHONE || track.muted) continue;
      muteOps.push(
        client.mutePublishedTrack(body.roomName, p.identity, track.sid, true)
          .then(() => true)
          .catch((err: unknown) => {
            console.error('mute track failed:', track.sid, err);
            return false;
          }),
      );
    }
  }
  const results = await Promise.all(muteOps);
  const muted = results.filter(Boolean).length;
  const attempted = results.length;
  // 부분 실패 시 ok=false로 클라이언트에 명시 — 이전엔 일부만 성공해도 ok:true로 반환해
  // 강사가 "전체 음소거 완료"로 오인.
  const ok = attempted === 0 || muted === attempted;

  const { logAudit } = await import('@/lib/audit');
  await logAudit({
    userId: session.user.id,
    action: 'VIDEO_MUTE_ALL',
    target: body.roomName,
    details: { mutedCount: muted, attempted, partialFailure: !ok },
  });

  return NextResponse.json({ data: { ok, mutedCount: muted, attemptedCount: attempted } });
});
