import { type NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

/**
 * PATCH /api/v1/notifications/read-all — 알림 일괄 읽음 처리
 * body: { channelId?: string; type?: string; classId?: string } — 필터 옵션 (없으면 전체)
 * classId 전달 시 해당 클래스 + DM 알림만 읽음 처리('내 알림' 현재 클래스 스코프와 일치 —
 * 다른 클래스의 안 읽음을 무심코 지우지 않도록). DM은 클래스 종속이 아니라 항상 포함.
 */
export const PATCH = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const body = await req.json().catch(() => ({})) as { channelId?: string; type?: string; classId?: string };

  const result = await prisma.notification.updateMany({
    where: {
      userId: session.user.id,
      isRead: false,
      ...(body.channelId ? { channelId: body.channelId } : {}),
      ...(body.type ? { type: body.type as 'THREAD_REPLY' } : {}),
      ...(body.classId
        ? { OR: [{ classId: body.classId }, { message: { channel: { type: 'DM' } } }] }
        : {}),
    },
    data: { isRead: true },
  });

  return NextResponse.json({ data: { updated: result.count } });
});
