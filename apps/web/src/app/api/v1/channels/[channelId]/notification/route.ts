import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isDmParticipant } from '@/app/api/v1/dm/_lib';
import { canAccessChannelContent } from '@/lib/permissions/channel-access';

type RouteContext = { params: Promise<{ channelId: string }> };

const BodySchema = z.object({ level: z.enum(['ALL', 'MENTIONS', 'NONE']) });

/**
 * 채널 알림 레벨 설정.
 * - NONE → upsert(끄기). MENTIONS(기본) → 행 삭제(행 없음 = 기본값).
 * - 응답: { data: { level } }
 */
export const PUT = withErrorHandler(async (req: Request, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const userId = session.user.id;
  const { channelId } = await ctx.params;

  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'Invalid level' } }, { status: 400 });
  }
  const { level } = parsed.data;

  const channel = await prisma.channel.findUnique({ where: { id: channelId } });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  // DM은 클래스 enrollment가 아니라 참가자 여부로 접근 결정 — DM 채널의 classId는 발신자의 임의
  // 첫 클래스라, 수신자가 그 클래스에 없어도 정당한 참가자다. (형제 라우트 messages/read와 동일 분기)
  if (channel.type === 'DM') {
    if (!isDmParticipant(channel.name, userId)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a participant' } }, { status: 403 });
    }
  } else {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId, classId: channel.classId } },
    });
    if (!enrollment) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } }, { status: 403 });
    }
    // 비공개 채널 접근권 검증 — ALL 레벨 푸시가 채널 내용을 비멤버에게 누출하지 않도록(형제 라우트 messages/read와 동일 게이트).
    const allowed = await canAccessChannelContent({
      channelId, userId, classId: channel.classId, enrollment, userRole: session.user.role,
    });
    if (!allowed) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a member of this private channel' } }, { status: 403 });
    }
  }

  if (level === 'MENTIONS') {
    await prisma.channelNotificationSetting.deleteMany({ where: { userId, channelId } });
  } else {
    await prisma.channelNotificationSetting.upsert({
      where: { userId_channelId: { userId, channelId } },
      create: { userId, channelId, level },
      update: { level },
    });
  }

  return NextResponse.json({ data: { level } });
});
