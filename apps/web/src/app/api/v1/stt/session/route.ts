/**
 * POST /api/v1/stt/session
 *
 * 클라이언트가 STT 슬롯을 요청. 응답으로 받은 wsUrl로 직접 Daglo 도커에 연결한다.
 * docs/stt-pipeline.md § 5.2, § 6 참조.
 *
 * 요청:
 *   { roomName, isFailover?, previousDagloId? }
 *
 * 응답 (200):
 *   { data: { wsUrl, sessionToken, dagloId, segmentSeq, expiresAt } }
 *
 * 에러:
 *   401 UNAUTHORIZED, 403 FORBIDDEN (룸 접근 권한 없음 / 룸 kind 비허용),
 *   503 STT_DISABLED, POOL_EMPTY, POOL_FULL (+ Retry-After 헤더)
 */
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { env } from '@/lib/env';
import { allocateSlot, type SlotAllocation } from '@/lib/stt-pool';
import { isSttEnabled, getSttAllowedRoomKinds, type SttRoomKind } from '@/lib/system-settings';
import { parseRoomName } from '../../livekit/webhook/parse-room-name';

interface SessionRequest {
  roomName?: string;
  isFailover?: boolean;
  previousDagloId?: string;
}

export const POST = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } },
      { status: 401 },
    );
  }

  // env 게이트
  if (env.stt.enabled !== 'true') {
    return NextResponse.json(
      { error: { code: 'STT_DISABLED', message: 'STT 기능이 비활성화 상태입니다' } },
      { status: 503 },
    );
  }
  // 런타임 토글
  if (!(await isSttEnabled())) {
    return NextResponse.json(
      { error: { code: 'STT_DISABLED', message: 'STT 기능이 일시 중단되었습니다' } },
      { status: 503 },
    );
  }

  const body = (await req.json()) as SessionRequest;
  if (!body.roomName || typeof body.roomName !== 'string') {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'roomName required' } },
      { status: 400 },
    );
  }

  const parsed = parseRoomName(body.roomName);
  if (parsed.kind === null) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'Invalid room name format' } },
      { status: 400 },
    );
  }

  // 룸 kind 화이트리스트 확인
  const allowedKinds = await getSttAllowedRoomKinds();
  if (!allowedKinds.has(parsed.kind as SttRoomKind)) {
    return NextResponse.json(
      {
        error: {
          code: 'FORBIDDEN',
          message: `STT is not enabled for room kind: ${parsed.kind}`,
        },
      },
      { status: 403 },
    );
  }

  // 룸 접근 권한 확인 — 강의실은 enrollment, 음성채널은 채널 멤버십
  const accessOk = await checkRoomAccess({
    userId: session.user.id,
    classId: parsed.classId,
    channelId: parsed.channelId,
  });
  if (!accessOk) {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: 'No access to this room' } },
      { status: 403 },
    );
  }

  // slot allocation key — 강의실/라운지는 classId, 음성채널은 channelId
  const slotKey = parsed.classId ?? parsed.channelId;
  if (!slotKey) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'Cannot determine slot key' } },
      { status: 400 },
    );
  }

  const result = await allocateSlot({
    classId: slotKey,
    isFailover: body.isFailover === true,
    excludeDagloId: body.previousDagloId,
  });

  if (!result.ok) {
    const status = result.error.code === 'POOL_FULL' ? 503 : 503;
    const headers: Record<string, string> = {};
    if (result.error.code === 'POOL_FULL') {
      headers['Retry-After'] = String(result.error.retryAfterSec);
    }
    return NextResponse.json({ error: result.error }, { status, headers });
  }

  const allocation: SlotAllocation = result.allocation;
  return NextResponse.json({
    data: {
      wsUrl: allocation.url,
      sessionToken: allocation.sessionToken,
      dagloId: allocation.dagloId,
      segmentSeq: allocation.segmentSeq,
      expiresAt: allocation.expiresAt,
      roomKind: parsed.kind,
      slotKey,
    },
  });
});

async function checkRoomAccess(args: {
  userId: string;
  classId: string | null;
  channelId: string | null;
}): Promise<boolean> {
  if (args.classId) {
    const enrollment = await prisma.enrollment.findFirst({
      where: { userId: args.userId, classId: args.classId },
      select: { id: true },
    });
    return enrollment !== null;
  }
  if (args.channelId) {
    const channel = await prisma.channel.findUnique({
      where: { id: args.channelId },
      select: { classId: true },
    });
    if (!channel) return false;
    const enrollment = await prisma.enrollment.findFirst({
      where: { userId: args.userId, classId: channel.classId },
      select: { id: true },
    });
    return enrollment !== null;
  }
  return false;
}
