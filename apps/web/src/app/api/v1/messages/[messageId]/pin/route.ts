import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canAccessChannelContent } from '@/lib/permissions/channel-access';
import { isDmParticipant } from '@/app/api/v1/dm/_lib';
import { canManagePins } from '@campfire/shared';

// 핀 토글
export const POST = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ messageId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { messageId } = await params;

  const message = await prisma.message.findUnique({
    where: { id: messageId, deletedAt: null },
    select: {
      id: true,
      channelId: true,
      pinnedAt: true,
      channel: { select: { classId: true, type: true, name: true, isPrivate: true, allowManagerBypass: true } },
    },
  });

  if (!message) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Message not found' } }, { status: 404 });
  }

  // 채널 접근 권한 — DM/private 채널에서 비참가자가 임의 메시지 pin 토글로
  // 채널 운영자의 핀 콘텐츠 조작 + 메시지 존재 확인 가능했음.
  if (message.channel.type === 'DM') {
    if (!isDmParticipant(message.channel.name, session.user.id)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a DM participant' } }, { status: 403 });
    }
  } else {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId: message.channel.classId } },
    });
    if (!enrollment && session.user.role !== 'ADMIN') {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
    }
    const allowed = await canAccessChannelContent({
      channelId: message.channelId,
      userId: session.user.id,
      classId: message.channel.classId,
      enrollment,
      userRole: session.user.role,
      channel: { isPrivate: message.channel.isPrivate, allowManagerBypass: message.channel.allowManagerBypass },
    });
    if (!allowed) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a member of this private channel' } }, { status: 403 });
    }
    if (!canManagePins(enrollment?.role, session.user.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: '핀 고정·해제는 강사·운영진만 가능합니다' } }, { status: 403 });
    }
  }

  const isPinned = !!message.pinnedAt;

  await prisma.message.update({
    where: { id: messageId },
    data: { pinnedAt: isPinned ? null : new Date() },
  });

  return NextResponse.json({
    data: { action: isPinned ? 'unpinned' : 'pinned' },
  });
});
