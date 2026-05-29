import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';

type RouteContext = { params: Promise<{ classId: string; channelId: string }> };

export const DELETE = withErrorHandler(async (_req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { classId, channelId } = await ctx.params;

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { type: true, classId: true },
  });
  // URL의 classId로 스코프 검증 — 다른 클래스의 채널을 id만으로 삭제하는 것 방지.
  if (!channel || channel.classId !== classId) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }
  if (channel.type === 'ANNOUNCEMENT') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '공지 채널은 삭제할 수 없습니다' } }, { status: 403 });
  }
  if (channel.type === 'DM') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot delete DM channels' } }, { status: 403 });
  }

  await prisma.channel.delete({ where: { id: channelId } });

  await logAudit({ userId: session.user.id, action: 'CHANNEL_DELETE', target: classId, details: { channelId } });

  return NextResponse.json({ data: { success: true } });
});
