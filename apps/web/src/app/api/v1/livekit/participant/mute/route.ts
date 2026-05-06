import { NextResponse } from 'next/server';
import { withErrorHandler } from '@/lib/api-error';
import { getRoomServiceClient } from '@/lib/livekit';
import { TrackSource } from 'livekit-server-sdk';
import { requireModerationOver } from '../_auth';

const SOURCE_MAP = {
  microphone: TrackSource.MICROPHONE,
  camera: TrackSource.CAMERA,
  screen_share: TrackSource.SCREEN_SHARE,
} as const;

const SOURCE_LABEL: Record<keyof typeof SOURCE_MAP, string> = {
  microphone: '마이크',
  camera: '카메라',
  screen_share: '화면공유',
};

type SourceKey = keyof typeof SOURCE_MAP;

export const POST = withErrorHandler(async (req: Request) => {
  const body = (await req.json()) as { classId?: string; roomName?: string; identity?: string; source?: SourceKey };
  if (!body.classId || !body.roomName || !body.identity) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'classId, roomName, identity required' } }, { status: 400 });
  }

  const sourceKey: SourceKey = body.source && body.source in SOURCE_MAP ? body.source : 'microphone';
  const targetSource = SOURCE_MAP[sourceKey];
  const label = SOURCE_LABEL[sourceKey];

  const guard = await requireModerationOver(body.classId, body.identity);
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
    if (track.source !== targetSource || track.muted) continue;
    attempted += 1;
    try {
      await client.mutePublishedTrack(body.roomName, body.identity, track.sid, true);
      muted += 1;
    } catch (err) {
      console.error('mute track failed:', track.sid, err);
    }
  }

  if (attempted > 0 && muted === 0) {
    return NextResponse.json({ error: { code: 'MUTE_FAILED', message: `${label} 음소거에 실패했습니다` } }, { status: 500 });
  }

  const auditAction =
    sourceKey === 'camera' ? 'VIDEO_DISABLE_CAMERA' :
    sourceKey === 'screen_share' ? 'VIDEO_DISABLE_SCREEN_SHARE' :
    'VIDEO_MUTE_PARTICIPANT';

  const { logAudit } = await import('@/lib/audit');
  await logAudit({
    userId: guard.session.user.id,
    action: auditAction,
    target: body.identity,
    details: { roomName: body.roomName, source: sourceKey, mutedCount: muted, attempted },
  });

  return NextResponse.json({ data: { ok: true, mutedCount: muted } });
});
