import { NextResponse } from 'next/server';
import { withErrorHandler } from '@/lib/api-error';
import { RoomServiceClient } from 'livekit-server-sdk';
import { requireInstructor } from '../_auth';

const apiKey = process.env['LIVEKIT_API_KEY'] ?? '';
const apiSecret = process.env['LIVEKIT_API_SECRET'] ?? '';
const livekitHost = process.env['LIVEKIT_HOST'] ?? 'http://livekit:7880';

export const POST = withErrorHandler(async (req: Request) => {
  const body = (await req.json()) as { classId?: string; roomName?: string; identity?: string };
  if (!body.classId || !body.roomName || !body.identity) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'classId, roomName, identity required' } }, { status: 400 });
  }

  const guard = await requireInstructor(body.classId);
  if (guard.error) return guard.error;

  const client = new RoomServiceClient(livekitHost, apiKey, apiSecret);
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
