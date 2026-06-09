import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { MANAGEMENT_ROLES, isManagementRole } from '@campfire/shared';
import { LECTURE_BOT_EMAIL } from '@/lib/lecture-system-message';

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

  // 마지막 매니저가 탈퇴하면 클래스 관리 불가 상태가 되므로 차단. (관리 권한은 매니저 단독 — 2026-05-27)
  if (isManagementRole(enrollment.role)) {
    const managementCount = await prisma.enrollment.count({
      where: { classId, role: { in: [...MANAGEMENT_ROLES] } },
    });
    if (managementCount <= 1) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot leave: you are the only manager' } }, { status: 403 });
    }
  }

  const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { name: true } });
  await prisma.enrollment.delete({ where: { id: enrollment.id } });

  // 알림봇 메시지 — 강의 봇은 제외하고 가장 먼저 만들어진 봇(시드 알림봇)을 결정적으로 선택.
  const bot = await prisma.user.findFirst({
    where: { globalRole: 'BOT', email: { not: LECTURE_BOT_EMAIL } },
    orderBy: { createdAt: 'asc' },
  });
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
