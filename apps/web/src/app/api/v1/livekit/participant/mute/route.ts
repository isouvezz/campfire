import { NextResponse } from 'next/server';
import { withErrorHandler } from '@/lib/api-error';
import { RoomServiceClient } from 'livekit-server-sdk';
import { requireInstructor } from '../_auth';

const apiKey = process.env['LIVEKIT_API_KEY'] ?? '';
const apiSecret = process.env['LIVEKIT_API_SECRET'] ?? '';
const livekitHost = process.env['LIVEKIT_HOST'] ?? 'http://livekit:7880';

const MICROPHONE_SOURCE = 1;

export const POST = withErrorHandler(async (req: Request) => {
  const body = (await req.json()) as { classId?: string; roomName?: string; identity?: string };
  if (!body.classId || !body.roomName || !body.identity) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'classId, roomName, identity required' } }, { status: 400 });
  }

  const guard = await requireInstructor(body.classId);
  if (guard.error) return guard.error;

  const client = new RoomServiceClient(livekitHost, apiKey, apiSecret);
  const participants = await client.listParticipants(body.roomName);
  const target = participants.find((p) => p.identity === body.identity);
  if (!target) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'participant not in room' } }, { status: 404 });
  }

  let muted = 0;
  for (const track of target.tracks) {
    if (track.source !== MICROPHONE_SOURCE || track.muted) continue;
    try {
      await client.mutePublishedTrack(body.roomName, body.identity, track.sid, true);
      muted += 1;
    } catch (err) {
      console.error('mute track failed:', track.sid, err);
    }
  }

  const { logAudit } = await import('@/lib/audit');
  await logAudit({
    userId: guard.session.user.id,
    action: 'VIDEO_MUTE_PARTICIPANT',
    target: body.identity,
    details: { roomName: body.roomName, mutedCount: muted },
  });

  return NextResponse.json({ data: { ok: true, mutedCount: muted } });
});
