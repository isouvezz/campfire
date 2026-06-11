import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canViewClass } from '@/lib/group-permissions';
import { getOrCreateLectureChannel } from '@/lib/lecture-chat-channel';

type Ctx = { params: Promise<{ classId: string }> };

export const GET = withErrorHandler(async (_req: NextRequest, ctx: Ctx) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await ctx.params;
  if (!(await canViewClass(session.user.id, session.user.role, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not authorized' } }, { status: 403 });
  }
  const channelId = await getOrCreateLectureChannel(classId);
  // 채널명도 함께 반환 — 도크 헤더/패널명이 하드코딩 대신 실제 채널명을 따라가 이름 변경 시 desync 방지.
  const ch = await prisma.channel.findUnique({ where: { id: channelId }, select: { name: true } });
  return NextResponse.json({ data: { channelId, channelName: ch?.name ?? '강의 채팅' } });
});
