import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';
import { ChannelType, ClassRole } from '@prisma/client';

type RouteContext = { params: Promise<{ classId: string }> };

export const POST = withErrorHandler(async (req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { classId } = await ctx.params;
  const body = (await req.json()) as { name?: string; copyMembers?: boolean };

  // Find source class with channels and optionally enrollments
  const source = await prisma.class.findUnique({
    where: { id: classId },
    include: {
      channels: { orderBy: { position: 'asc' } },
      enrollments: body.copyMembers ? { select: { userId: true, role: true } } : false,
    },
  });

  if (!source) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: '원본 클래스를 찾을 수 없습니다' } }, { status: 404 });
  }

  const newName = body.name?.trim() || `${source.name} (복사본)`;

  // Create new class with same channels
  const newClass = await prisma.class.create({
    data: {
      name: newName,
      description: source.description,
      channels: {
        create: source.channels.map((ch) => ({
          name: ch.name,
          type: ch.type as ChannelType,
          position: ch.position,
        })),
      },
      ...(body.copyMembers && source.enrollments
        ? {
            enrollments: {
              create: (source.enrollments as { userId: string; role: string }[]).map((e) => ({
                userId: e.userId,
                role: e.role as ClassRole,
              })),
            },
          }
        : {}),
    },
  });

  const counts = await prisma.class.findUnique({
    where: { id: newClass.id },
    select: { _count: { select: { channels: true, enrollments: true } } },
  });

  await logAudit({
    userId: session.user.id,
    action: 'class.clone',
    target: newClass.id,
    details: { sourceClassId: classId, sourceName: source.name, copyMembers: !!body.copyMembers },
  });

  return NextResponse.json({
    data: {
      id: newClass.id,
      name: newClass.name,
      channelCount: counts?._count.channels ?? 0,
      memberCount: counts?._count.enrollments ?? 0,
    },
  }, { status: 201 });
});
