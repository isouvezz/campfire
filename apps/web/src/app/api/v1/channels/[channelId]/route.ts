import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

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

  // DM 채널은 삭제 불가
  if (channel.type === 'DM') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot delete DM channels' } }, { status: 403 });
  }

  // 권한 확인: ADMIN 또는 해당 클래스 INSTRUCTOR
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    });
    if (!enrollment || enrollment.role !== 'INSTRUCTOR') {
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
