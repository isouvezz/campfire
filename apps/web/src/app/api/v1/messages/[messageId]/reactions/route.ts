import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canAccessChannelContent } from '@/lib/permissions/channel-access';
import { isDmParticipant } from '@/app/api/v1/dm/_lib';

// 반응 토글 (추가 또는 제거)
export const POST = withErrorHandler(async (req: Request, { params }: { params: Promise<{ messageId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { messageId } = await params;
  const body = (await req.json()) as { emoji?: string };

  if (!body.emoji || body.emoji.length > 32) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid emoji' } }, { status: 400 });
  }

  const message = await prisma.message.findUnique({
    where: { id: messageId, deletedAt: null },
    select: {
      id: true,
      channelId: true,
      channel: { select: { classId: true, type: true, name: true, isPrivate: true, allowManagerBypass: true } },
    },
  });

  if (!message) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Message not found' } }, { status: 404 });
  }

  // 채널 접근 권한 확인 — DM/private 채널에서 비참가자가 reaction 으로 메시지 존재
  // 인지 + 다른 사용자 reaction 시그널 확보 가능했음.
  if (message.channel.type === 'DM') {
    if (!isDmParticipant(message.channel.name, session.user.id)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a DM participant' } }, { status: 403 });
    }
  } else {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId: message.channel.classId } },
    });
    if (!enrollment && session.user.role !== 'ADMIN') {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
    }
    const allowed = await canAccessChannelContent({
      channelId: message.channelId,
      userId: session.user.id,
      classId: message.channel.classId,
      enrollment,
      userRole: session.user.role,
      channel: { isPrivate: message.channel.isPrivate, allowManagerBypass: message.channel.allowManagerBypass },
    });
    if (!allowed) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a member of this private channel' } }, { status: 403 });
    }
  }

  // 이미 존재하면 삭제 (토글), 없으면 추가
  const existing = await prisma.reaction.findUnique({
    where: { messageId_userId_emoji: { messageId, userId: session.user.id, emoji: body.emoji } },
  });

  if (existing) {
    await prisma.reaction.delete({ where: { id: existing.id } });
    return NextResponse.json({ data: { action: 'removed', emoji: body.emoji } });
  }

  await prisma.reaction.create({
    data: { messageId, userId: session.user.id, emoji: body.emoji },
  });

  return NextResponse.json({ data: { action: 'added', emoji: body.emoji } }, { status: 201 });
});

// 메시지의 모든 반응 조회 (집계)
export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ messageId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { messageId } = await params;

  // 채널 접근 권한 확인 — POST와 동일한 gate (private 채널·DM에서 비참가자가 반응 목록·반응자 이름 열람 불가)
  const message = await prisma.message.findUnique({
    where: { id: messageId, deletedAt: null },
    select: {
      id: true,
      channelId: true,
      channel: { select: { classId: true, type: true, name: true, isPrivate: true, allowManagerBypass: true } },
    },
  });

  if (!message) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Message not found' } }, { status: 404 });
  }

  if (message.channel.type === 'DM') {
    if (!isDmParticipant(message.channel.name, session.user.id)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a DM participant' } }, { status: 403 });
    }
  } else {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId: message.channel.classId } },
    });
    if (!enrollment && session.user.role !== 'ADMIN') {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
    }
    const allowed = await canAccessChannelContent({
      channelId: message.channelId,
      userId: session.user.id,
      classId: message.channel.classId,
      enrollment,
      userRole: session.user.role,
      channel: { isPrivate: message.channel.isPrivate, allowManagerBypass: message.channel.allowManagerBypass },
    });
    if (!allowed) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a member of this private channel' } }, { status: 403 });
    }
  }

  const reactions = await prisma.reaction.findMany({
    where: { messageId }, take: 100,
    // 달린 순서 고정 — orderBy 없으면 토글(삭제+재생성) 시 heap 순서가 바뀌어 이모지 그룹 순서가 흔들림.
    orderBy: { createdAt: 'asc' },
    select: { emoji: true, userId: true, user: { select: { name: true } } },
  });

  // 이모지별 집계
  const grouped = new Map<string, { count: number; users: string[]; reacted: boolean }>();
  for (const r of reactions) {
    const entry = grouped.get(r.emoji) ?? { count: 0, users: [], reacted: false };
    entry.count++;
    entry.users.push(r.user.name);
    if (r.userId === session.user.id) entry.reacted = true;
    grouped.set(r.emoji, entry);
  }

  const data = Array.from(grouped.entries()).map(([emoji, info]) => ({
    emoji,
    count: info.count,
    users: info.users,
    reacted: info.reacted,
  }));

  return NextResponse.json({ data });
});
