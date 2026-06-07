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

  const trimmedName = name?.trim();
  if (!trimmedName) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '채널명 필수' } }, { status: 400 });
  }
  if (trimmedName.length > 50) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '채널명은 50자 이내여야 합니다' } }, { status: 400 });
  }
  // 타입 검증 — web 채널 생성과 동일하게 TEXT/ANNOUNCEMENT/VOICE만 허용(DM·미정의 타입 차단).
  const resolvedType = type || 'TEXT';
  if (!(['TEXT', 'ANNOUNCEMENT', 'VOICE'] as const).includes(resolvedType as 'TEXT' | 'ANNOUNCEMENT' | 'VOICE')) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '유효하지 않은 채널 타입입니다' } }, { status: 400 });
  }

  // Get max position for ordering
  const maxPos = await prisma.channel.aggregate({
    where: { classId },
    _max: { position: true },
  });

  const channel = await prisma.channel.create({
    data: {
      name: trimmedName,
      type: resolvedType as ChannelType,
      classId,
      position: (maxPos._max.position ?? -1) + 1,
    },
  });

  await logAudit({ userId: session.user.id, action: 'CHANNEL_CREATE', target: classId, details: { channelName: name, type } });

  return NextResponse.json({ data: channel }, { status: 201 });
});
