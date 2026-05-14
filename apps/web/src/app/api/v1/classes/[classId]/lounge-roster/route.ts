import { NextRequest, NextResponse } from 'next/server';
import { RoomServiceClient } from 'livekit-server-sdk';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ classId: string }> }) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }
  let count = 0;
  try {
    const client = new RoomServiceClient(env.livekit.host ?? 'http://livekit:7880', env.livekit.apiKey(), env.livekit.apiSecret());
    const participants = await client.listParticipants(`class-${classId}-lounge`);
    count = participants.length;
  } catch {
    count = 0;
  }
  return NextResponse.json({ data: { count } });
}
