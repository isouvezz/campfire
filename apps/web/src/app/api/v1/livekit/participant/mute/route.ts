import { NextResponse } from 'next/server';
import { withErrorHandler } from '@/lib/api-error';
import { getRoomServiceClient } from '@/lib/livekit';
import { requireInstructor } from '../_auth';

const MICROPHONE_SOURCE = 1;

export const POST = withErrorHandler(async (req: Request) => {
  const body = (await req.json()) as { classId?: string; roomName?: string; identity?: string };
  if (!body.classId || !body.roomName || !body.identity) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'classId, roomName, identity required' } }, { status: 400 });
  }

  const guard = await requireInstructor(body.classId);
  if (guard.error) return guard.error;

  const client = getRoomServiceClient();
  const participants = await client.listParticipants(body.roomName);
  const target = participants.find((p) => p.identity === body.identity);
  if (!target) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'participant not in room' } }, { status: 404 });
  }

  let muted = 0;
  let attempted = 0;
  for (const track of target.tracks) {
    if (track.source !== MICROPHONE_SOURCE || track.muted) continue;
    attempted += 1;
    try {
      await client.mutePublishedTrack(body.roomName, body.identity, track.sid, true);
      muted += 1;
    } catch (err) {
      console.error('mute track failed:', track.sid, err);
    }
  }

  // 음소거할 트랙이 있었는데 모두 실패한 경우 — 클라이언트가 success로 오인하지 않도록 에러 응답
  if (attempted > 0 && muted === 0) {
    return NextResponse.json({ error: { code: 'MUTE_FAILED', message: '마이크 음소거에 실패했습니다' } }, { status: 500 });
  }

  const { logAudit } = await import('@/lib/audit');
  await logAudit({
    userId: guard.session.user.id,
    action: 'VIDEO_MUTE_PARTICIPANT',
    target: body.identity,
    details: { roomName: body.roomName, mutedCount: muted, attempted },
  });

  return NextResponse.json({ data: { ok: true, mutedCount: muted } });
});
