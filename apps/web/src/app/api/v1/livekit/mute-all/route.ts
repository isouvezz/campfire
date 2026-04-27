import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { RoomServiceClient } from 'livekit-server-sdk';

const apiKey = process.env['LIVEKIT_API_KEY'] ?? '';
const apiSecret = process.env['LIVEKIT_API_SECRET'] ?? '';
const livekitHost = process.env['LIVEKIT_HOST'] ?? 'http://livekit:7880';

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
  const isInstructor = enrollment?.role === 'INSTRUCTOR' || enrollment?.role === 'TA';
  if (!isAdmin && !isInstructor) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Instructor only' } }, { status: 403 });
  }

  const client = new RoomServiceClient(livekitHost, apiKey, apiSecret);
  const participants = await client.listParticipants(body.roomName);

  const MICROPHONE_SOURCE = 1;
  const muteOps: Promise<boolean>[] = [];
  for (const p of participants) {
    if (p.identity === session.user.id) continue;
    for (const track of p.tracks) {
      if (track.source !== MICROPHONE_SOURCE || track.muted) continue;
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

  const { logAudit } = await import('@/lib/audit');
  await logAudit({
    userId: session.user.id,
    action: 'VIDEO_MUTE_ALL',
    target: body.roomName,
    details: { mutedCount: muted },
  });

  return NextResponse.json({ data: { ok: true, mutedCount: muted } });
});
