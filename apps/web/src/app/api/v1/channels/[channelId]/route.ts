import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';
import { canManageChannelMeta } from '@/lib/permissions/channel-access';
import { emitChannelAccessChanged } from '@/lib/socket-emitter';

const PatchChannelSchema = z.object({
  name: z.string().trim().min(1).max(50).optional(),
  description: z.string().max(500).nullable().optional(),
  position: z.number().int().optional(),
  allowManagerBypass: z.boolean().optional(),
  categoryId: z.string().nullable().optional(),
});

// 채널 수정 (이름 변경, 순서 변경)
export const PATCH = withErrorHandler(async (req: Request, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId } = await params;
  const body = await req.json();
  const parsed = PatchChannelSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'Invalid body' } }, { status: 400 });
  }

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

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    select: { role: true },
  });

  const allowed = await canManageChannelMeta({
    channelId, userId: session.user.id, classId: channel.classId,
    enrollment, userRole: session.user.role,
  });
  if (!allowed) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot manage channel' } }, { status: 403 });
  }

  // 채널 수정은 명시 관리 권한자만 (shared의 isManagementRole로 일관성 유지)
  const isManagementOrAdmin = session.user.role === 'ADMIN' ||
    (enrollment && isManagementRole(enrollment.role));
  if (!isManagementOrAdmin) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Only managers can edit channel' } }, { status: 403 });
  }

  const updateData: { name?: string; description?: string | null; position?: number; allowManagerBypass?: boolean; categoryId?: string | null } = {};
  if (parsed.data.name?.trim()) updateData.name = parsed.data.name.trim();
  if (parsed.data.description !== undefined) updateData.description = parsed.data.description?.trim() || null;
  if (typeof parsed.data.position === 'number') updateData.position = parsed.data.position;
  if (parsed.data.allowManagerBypass !== undefined) updateData.allowManagerBypass = parsed.data.allowManagerBypass;

  if (parsed.data.categoryId !== undefined) {
    if (typeof parsed.data.categoryId === 'string') {
      const cat = await prisma.channelCategory.findUnique({
        where: { id: parsed.data.categoryId },
        select: { classId: true },
      });
      if (!cat || cat.classId !== channel.classId) {
        return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'categoryId가 같은 클래스의 카테고리가 아님' } }, { status: 400 });
      }
    }
    updateData.categoryId = parsed.data.categoryId;
  }

  if (Object.keys(updateData).length === 0) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Nothing to update' } }, { status: 400 });
  }

  const updated = await prisma.channel.update({
    where: { id: channelId },
    data: updateData,
  });

  // allowManagerBypass 변경 시 — 강사·보조강사·매니저 전체에게 채널 접근 변경 알림
  if (parsed.data.allowManagerBypass !== undefined) {
    try {
      const managers = await prisma.enrollment.findMany({
        where: { classId: channel.classId, role: { in: ['INSTRUCTOR', 'ASSISTANT', 'MANAGER'] } },
        select: { userId: true },
      });
      await emitChannelAccessChanged(managers.map((m) => m.userId));
    } catch (err) {
      console.error('[channel PATCH] socket emit failed:', err);
    }
  }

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
