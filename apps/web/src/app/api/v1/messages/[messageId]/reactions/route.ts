import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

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
    select: { id: true, channel: { select: { classId: true } } },
  });

  if (!message) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Message not found' } }, { status: 404 });
  }

  // enrollment 확인
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: message.channel.classId } },
  });

  if (!enrollment && session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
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

  const reactions = await prisma.reaction.findMany({
    where: { messageId }, take: 100,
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
