import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

// 채널 수정 (이름 변경, 순서 변경)
export const PATCH = withErrorHandler(async (req: Request, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId } = await params;
  const body = (await req.json()) as { name?: string; description?: string | null; position?: number };

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { classId: true, type: true },
  });

  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  if (channel.type === 'DM') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot modify DM channels' } }, { status: 403 });
  }

  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Only instructors can modify channels' } }, { status: 403 });
    }
  }

  const updateData: { name?: string; description?: string | null; position?: number } = {};
  if (body.name?.trim()) updateData.name = body.name.trim();
  if (body.description !== undefined) updateData.description = body.description?.trim() || null;
  if (typeof body.position === 'number') updateData.position = body.position;

  if (Object.keys(updateData).length === 0) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Nothing to update' } }, { status: 400 });
  }

  const updated = await prisma.channel.update({
    where: { id: channelId },
    data: updateData,
  });

  return NextResponse.json({
    data: {
      id: updated.id,
      classId: updated.classId,
      name: updated.name,
      description: updated.description,
      type: updated.type,
      isPrivate: updated.isPrivate,
      position: updated.position,
      createdAt: updated.createdAt.toISOString(),
    },
  });
});

// 채널 삭제 (강사/어드민만)
export const DELETE = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId } = await params;

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { classId: true, type: true },
  });

  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  // DM·공지 채널은 삭제 불가 (공지: 클래스마다 1개 보장 정책)
  if (channel.type === 'DM') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot delete DM channels' } }, { status: 403 });
  }
  if (channel.type === 'ANNOUNCEMENT') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '공지 채널은 삭제할 수 없습니다' } }, { status: 403 });
  }

  // 권한 확인: ADMIN 또는 해당 클래스 관리 역할(강사·보조강사·매니저)
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Only instructors can delete channels' } }, { status: 403 });
    }
  }

  // 채널 + 관련 데이터 삭제 (cascade)
  await prisma.$transaction([
    prisma.channelMember.deleteMany({ where: { channelId } }),
    prisma.voiceParticipant.deleteMany({ where: { channelId } }),
    prisma.reaction.deleteMany({ where: { message: { channelId } } }),
    prisma.attachment.deleteMany({ where: { message: { channelId } } }),
    prisma.channelReadState.deleteMany({ where: { channelId } }),
    prisma.message.deleteMany({ where: { channelId } }),
    prisma.channel.delete({ where: { id: channelId } }),
  ]);

  return NextResponse.json({ data: { ok: true } });
});
