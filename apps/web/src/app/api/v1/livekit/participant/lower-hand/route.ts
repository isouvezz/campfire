import { NextResponse } from 'next/server';
import { withErrorHandler } from '@/lib/api-error';
import { getRoomServiceClient } from '@/lib/livekit';
import { requireModerationOver } from '../_auth';

export const POST = withErrorHandler(async (req: Request) => {
  const body = (await req.json()) as { classId?: string; roomName?: string; identity?: string };
  if (!body.classId || !body.roomName || !body.identity) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'classId, roomName, identity required' } }, { status: 400 });
  }

  const guard = await requireModerationOver(body.classId, body.identity);
  if (guard.error) return guard.error;

  const client = getRoomServiceClient();
  await client.updateParticipant(body.roomName, body.identity, { attributes: { handRaised: 'false' } });

  const { logAudit } = await import('@/lib/audit');
  await logAudit({
    userId: guard.session.user.id,
    action: 'VIDEO_LOWER_HAND',
    target: body.identity,
    details: { roomName: body.roomName },
  });

  return NextResponse.json({ data: { ok: true } });
});
