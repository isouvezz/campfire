import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';
import { ChannelType } from '@prisma/client';

type RouteContext = { params: Promise<{ classId: string }> };

export const POST = withErrorHandler(async (req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { classId } = await ctx.params;
  const { name, type } = (await req.json()) as { name: string; type: string };

  if (!name?.trim()) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '채널명 필수' } }, { status: 400 });
  }

  // Get max position for ordering
  const maxPos = await prisma.channel.aggregate({
    where: { classId },
    _max: { position: true },
  });

  const channel = await prisma.channel.create({
    data: {
      name: name.trim(),
      type: (type || 'TEXT') as ChannelType,
      classId,
      position: (maxPos._max.position ?? -1) + 1,
    },
  });

  await logAudit({ userId: session.user.id, action: 'CHANNEL_CREATE', target: classId, details: { channelName: name, type } });

  return NextResponse.json({ data: channel }, { status: 201 });
});
