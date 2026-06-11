import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';
import { canManageChannelMeta, canAccessChannelContent } from '@/lib/permissions/channel-access';
import { emitChannelAccessChanged, getEmitter } from '@/lib/socket-emitter';

const PatchChannelSchema = z.object({
  name: z.string().trim().min(1).max(50).optional(),
  description: z.string().max(500).nullable().optional(),
  position: z.number().int().optional(),
  allowManagerBypass: z.boolean().optional(),
  categoryId: z.string().nullable().optional(),
  isArchived: z.boolean().optional(),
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
    select: { classId: true, type: true, isArchived: true },
  });

  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  if (channel.type === 'DM') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot modify DM channels' } }, { status: 403 });
  }

  // 강의(LECTURE) 채널은 이름변경·이동(순서/카테고리)은 일반 채널처럼 허용하되, 아카이브(true)만 차단한다.
  // (아카이브되면 사이드바에서 다시 숨겨지고 getOrCreateLectureChannel이 복구 못 하는 자가봉인이 됨. 복원=false는 허용.)
  if (channel.type === 'LECTURE' && parsed.data.isArchived === true) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot archive LECTURE channels' } }, { status: 403 });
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

  const updateData: {
    name?: string; description?: string | null; position?: number;
    allowManagerBypass?: boolean; categoryId?: string | null; isArchived?: boolean;
  } = {};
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

  if (parsed.data.isArchived !== undefined) {
    // 아카이빙 시 VOICE 채널에 활성 참가자가 있으면 차단
    if (parsed.data.isArchived && channel.type === 'VOICE') {
      const activeParticipant = await prisma.voiceParticipant.findFirst({
        where: { channelId },
        select: { id: true },
      });
      if (activeParticipant) {
        return NextResponse.json({
          error: { code: 'CONFLICT', message: '현재 통화 중인 참가자가 있습니다. 통화가 끝난 후 비활성화하세요.' },
        }, { status: 409 });
      }
    }
    updateData.isArchived = parsed.data.isArchived;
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

  // isArchived 변경 시 — 아카이브: channel:deleted(사이드바 제거), 복원: channel:created(재추가)
  if (parsed.data.isArchived !== undefined) {
    try {
      const enrollments = await prisma.enrollment.findMany({
        where: { classId: channel.classId },
        select: { userId: true, role: true },
      });
      const emitter = await getEmitter();
      if (parsed.data.isArchived) {
        // 아카이브 — 접근 가능했던 전원에게 channel:deleted (사이드바 제거). 비멤버는 애초에 안 보였으므로 무해.
        for (const e of enrollments) {
          emitter.to(`user:${e.userId}`).emit('channel:deleted', { classId: channel.classId, channelId });
        }
      } else {
        // 복원 — 채널 생성 경로(chat-handler channel:created)와 동일하게 가시 사용자에게만 발행.
        // 공개: 전원, 비공개: 실제 콘텐츠 접근 가능자(멤버·그룹·관리/ADMIN)만 — 비멤버 노출 방지.
        const channelMeta = { isPrivate: updated.isPrivate, allowManagerBypass: updated.allowManagerBypass, isArchived: false };
        for (const e of enrollments) {
          const canContent = await canAccessChannelContent({
            channelId, userId: e.userId, classId: channel.classId,
            enrollment: { role: e.role }, userRole: undefined, channel: channelMeta,
          });
          if (!canContent) continue;
          const channelPayload = {
            id: updated.id,
            classId: updated.classId,
            name: updated.name,
            description: updated.description,
            type: updated.type,
            isPrivate: updated.isPrivate,
            isArchived: updated.isArchived,
            position: updated.position,
            categoryId: updated.categoryId,
            createdAt: updated.createdAt.toISOString(),
            allowManagerBypass: updated.allowManagerBypass,
            isFavorited: false,
            isHidden: false,
            favoritePosition: undefined,
            notifLevel: 'MENTIONS',
            canAccessContent: true,
          };
          emitter.to(`user:${e.userId}`).emit('channel:created', { classId: channel.classId, channel: channelPayload });
        }
      }
    } catch (err) {
      console.error('[channel PATCH] archive socket emit failed:', err);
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
      isArchived: updated.isArchived,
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

  // DM 채널만 삭제 불가. 공지(ANNOUNCEMENT)는 TEXT와 동일하게 관리권한자가 삭제 가능.
  // (공지 ≥1 보장은 백필로 1회 적용된 제품 선호일 뿐 기술적 불변식이 아니며,
  //  의도된 제거 경로였던 TEXT 토글이 미구현이라 삭제 차단은 데드엔드였음.)
  if (channel.type === 'DM') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot delete DM channels' } }, { status: 403 });
  }

  // 강의(LECTURE) 채널은 클래스당 1개인 시스템 채널이라 삭제 불가(사이드바엔 일반 채널처럼 노출되지만 제거는 막는다).
  if (channel.type === 'LECTURE') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot delete LECTURE channels' } }, { status: 403 });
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
