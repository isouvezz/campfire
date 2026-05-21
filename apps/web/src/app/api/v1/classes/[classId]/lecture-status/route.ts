import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { getRoomServiceClient } from '@/lib/livekit';

/**
 * 강의 LiveKit room 활성 참가자 수 조회 — 사이드바 강의 entry의 LIVE 표시용.
 *
 * - room = `class-{classId}`. 비어 있으면 "room not found" → participantCount=0.
 * - 호출자는 클래스 enrollment 보유자만.
 * - LiveKit ground truth라 즉시 정합 (음성 채널처럼 DB cleanup 시점차 없음).
 */
export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { userId: true },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  const roomName = `class-${classId}`;
  let participantCount = 0;
  try {
    const svc = getRoomServiceClient();
    const participants = await svc.listParticipants(roomName);
    participantCount = participants.length;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes('not found') && !msg.includes('room not found')) {
      console.error('[lecture-status] listParticipants failed:', err);
    }
  }

  return NextResponse.json({
    data: { isLive: participantCount > 0, participantCount },
  });
});
