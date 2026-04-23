import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

// DM 목록 조회
export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  // 내가 참여한 DM 채널 조회 (DM 채널은 classId가 없으므로 특별 처리)
  // DM 채널명은 "dm:{userId1}:{userId2}" 형태로 저장
  const channels = await prisma.channel.findMany({
    where: {
      type: 'DM',
      name: { contains: session.user.id },
    },
    orderBy: { createdAt: 'desc' },
    include: {
      messages: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { content: true, createdAt: true },
      },
    },
  });

  const data = await Promise.all(
    channels.map(async (ch) => {
      // DM 상대방 찾기 — dm:uuid1:uuid2 형식에서 본인이 아닌 UUID 추출
      const parts = ch.name.split(':');
      const otherUserId = parts.find((p) => p !== 'dm' && p !== session.user.id);
      if (!otherUserId) {
        // 잘못된 DM 채널 형식 — 건너뜀
        return null;
      }
      const otherUser = await prisma.user.findUnique({ where: { id: otherUserId }, select: { id: true, name: true } });

      return {
        channelId: ch.id,
        otherUser: otherUser ?? { id: otherUserId, name: 'Unknown' },
        lastMessage: ch.messages[0] ?? null,
      };
    }),
  );

  return NextResponse.json({ data: data.filter(Boolean) });
});

// DM 채널 생성 (또는 기존 반환)
export const POST = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const body = (await req.json()) as { targetUserId?: string };
  if (!body.targetUserId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'targetUserId required' } }, { status: 400 });
  }

  if (body.targetUserId === session.user.id) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Cannot DM yourself' } }, { status: 400 });
  }

  // 이미 존재하는 DM 채널 확인
  const [id1, id2] = [session.user.id, body.targetUserId].sort();
  const dmName = `dm:${id1}:${id2}`;

  let channel = await prisma.channel.findFirst({
    where: { type: 'DM', name: dmName },
  });

  if (!channel) {
    // DM 채널은 class 없이 생성 (classId를 nullable로 변경 필요하지만,
    // 현재 스키마에서 classId는 필수이므로 임시로 첫 번째 공유 클래스 사용)
    const sharedEnrollment = await prisma.enrollment.findFirst({
      where: { userId: session.user.id },
      select: { classId: true },
    });

    if (!sharedEnrollment) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'No class enrollment' } }, { status: 403 });
    }

    channel = await prisma.channel.create({
      data: {
        name: dmName,
        type: 'DM',
        classId: sharedEnrollment.classId,
      },
    });
  }

  const otherUser = await prisma.user.findUnique({
    where: { id: body.targetUserId },
    select: { id: true, name: true },
  });

  return NextResponse.json({
    data: {
      channelId: channel.id,
      otherUser: otherUser ?? { id: body.targetUserId, name: 'Unknown' },
    },
  }, { status: 201 });
});
