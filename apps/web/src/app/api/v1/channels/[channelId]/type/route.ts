import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { getEmitter } from '@/lib/socket-emitter';
import { isManagementRole } from '@campfire/shared';

const ALLOWED_NEW_TYPES = new Set(['TEXT', 'ANNOUNCEMENT']);

export const PATCH = withErrorHandler(async (req: Request, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { channelId } = await params;
  const channel = await prisma.channel.findUnique({ where: { id: channelId } });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }
  if (channel.type === 'DM' || channel.type === 'VOICE') {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'DM/VOICE 채널은 type 변경 불가' } }, { status: 400 });
  }
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }
  const body = await req.json().catch(() => ({}));
  const newType = typeof body.type === 'string' ? body.type : '';
  if (!ALLOWED_NEW_TYPES.has(newType)) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'type은 TEXT 또는 ANNOUNCEMENT' } }, { status: 400 });
  }
  const updated = await prisma.channel.update({
    where: { id: channelId },
    data: { type: newType as 'TEXT' | 'ANNOUNCEMENT' },
  });

  // 실시간 broadcast — 같은 클래스의 등록 사용자에게 type 변경 알림
  // (channel room 대신 user room으로 — chat-handler 패턴과 일관)
  try {
    const enrollments = await prisma.enrollment.findMany({
      where: { classId: channel.classId },
      select: { userId: true },
    });
    if (enrollments.length > 0) {
      const emitter = await getEmitter();
      const payload = {
        channelId,
        classId: channel.classId,
        type: updated.type,
      };
      for (const e of enrollments) {
        emitter.to(`user:${e.userId}`).emit('channel:typeChanged', payload);
      }
    }
  } catch (err) {
    console.error('[channel type PATCH] socket broadcast failed:', err);
  }

  return NextResponse.json({
    data: {
      channel: {
        id: updated.id,
        classId: updated.classId,
        name: updated.name,
        description: updated.description,
        type: updated.type,
        isPrivate: updated.isPrivate,
        position: updated.position,
        createdAt: updated.createdAt.toISOString(),
      },
    },
  });
});
