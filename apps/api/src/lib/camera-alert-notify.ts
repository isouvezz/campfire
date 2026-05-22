import { prisma } from './prisma.js';
import { buildDmChannelName } from './dm-name.js';

interface NotifyInput {
  classId: string;
  className: string;
  targetUserId: string;
  targetUserName: string;
  offMinutes: number;
  recipientUserIds: string[];
}

/**
 * 카메라 미점등 알림 — 매니저+ 수신자에게 봇 DM + 인앱 알림.
 *
 * Notification은 messageId/channelId가 NOT NULL이라 독립 생성 불가 →
 * 봇 DM 메시지를 먼저 만들고 그 message.id/channelId를 Notification이 참조한다.
 * (수신자가 알림을 클릭하면 봇과의 DM으로 이동.)
 */
export async function notifyCameraOff(input: NotifyInput): Promise<void> {
  const { classId, className, targetUserId, targetUserName, offMinutes, recipientUserIds } = input;
  if (recipientUserIds.length === 0) return;

  // 봇은 클래스별(ClassBot) — globalRole BOT findFirst는 다른 클래스 봇을 집을 수 있어 금지.
  const classBot = await prisma.classBot.findUnique({ where: { classId }, select: { userId: true } });
  if (!classBot) {
    console.warn(`[camera-alert] class=${classId} ClassBot 없음 — 알림 skip`);
    return;
  }
  const bot = { id: classBot.userId };

  // 수신자가 실제 매니저+ 인지 방어적 검증 (설정 저장 시에도 검증하지만 한 겹 더).
  const validRecipients = await prisma.enrollment.findMany({
    where: {
      classId,
      userId: { in: recipientUserIds },
      role: { in: ['INSTRUCTOR', 'ASSISTANT', 'MANAGER'] },
    },
    select: { userId: true },
  });

  const content = `📷 ${targetUserName}님이 ${offMinutes}분째 카메라를 끄고 있습니다 (${className}).`;

  for (const { userId: recipientId } of validRecipients) {
    if (recipientId === targetUserId) continue; // 본인이 매니저면 자기 알림 skip
    try {
      // 1) 봇↔수신자 DM 채널 보장
      const dmName = buildDmChannelName(bot.id, recipientId);
      let channel = await prisma.channel.findFirst({ where: { type: 'DM', name: dmName }, select: { id: true } });
      if (!channel) {
        channel = await prisma.channel.create({
          data: {
            name: dmName,
            type: 'DM',
            classId,
            isPrivate: true,
            allowManagerBypass: false,
            members: { create: [{ userId: bot.id }, { userId: recipientId }] },
          },
          select: { id: true },
        }).catch(async () => {
          // 동시 생성 race → 기존 조회
          return prisma.channel.findFirst({ where: { type: 'DM', name: dmName }, select: { id: true } });
        });
      }
      if (!channel) continue;

      // 2) 봇 DM 메시지 생성
      const message = await prisma.message.create({
        data: { channelId: channel.id, userId: bot.id, content },
        select: { id: true },
      });

      // 3) 인앱 알림 — 위 메시지 참조 (messageId/channelId NOT NULL)
      await prisma.notification.create({
        data: {
          userId: recipientId,
          type: 'CAMERA_OFF_ALERT',
          messageId: message.id,
          channelId: channel.id,
          classId,
        },
      });
    } catch (err) {
      console.error(`[camera-alert] notify recipient=${recipientId} failed:`, err);
    }
  }
}
