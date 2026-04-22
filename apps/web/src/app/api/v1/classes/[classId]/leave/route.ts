import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const POST = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });

  if (!enrollment) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Not enrolled in this class' } }, { status: 404 });
  }

  // 강사는 탈퇴 불가 (클래스에 최소 1명의 강사 필요)
  if (enrollment.role === 'INSTRUCTOR') {
    const instructorCount = await prisma.enrollment.count({
      where: { classId, role: 'INSTRUCTOR' },
    });
    if (instructorCount <= 1) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot leave: you are the only instructor' } }, { status: 403 });
    }
  }

  const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { name: true } });
  await prisma.enrollment.delete({ where: { id: enrollment.id } });

  // 알림봇 메시지
  const bot = await prisma.user.findFirst({ where: { globalRole: 'BOT' } });
  if (bot) {
    const generalChannel = await prisma.channel.findFirst({ where: { classId, type: 'TEXT' } });
    if (generalChannel) {
      await prisma.message.create({
        data: {
          channelId: generalChannel.id,
          userId: bot.id,
          content: `📢 **${user?.name ?? '알 수 없음'}**님이 클래스를 떠났습니다.`,
        },
      });
    }
  }

  return NextResponse.json({ data: { ok: true } });
});
