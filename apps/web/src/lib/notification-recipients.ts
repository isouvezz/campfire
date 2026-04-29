import { prisma } from '@/lib/prisma';

/**
 * 스레드 답글 알림 대상자 산출 — parent author + 다른 답글 작성자 union, 답글 작성자 본인 제외.
 * distinct userId 단일 쿼리로 N+1 회피.
 * 사적 채널(isPrivate=true)이면 현재 멤버만 남겨 멤버 제거된 이전 작성자 알림 누수 차단.
 */
export async function computeThreadReplyRecipients(
  parentMessageId: string,
  replyAuthorId: string,
  channelId: string,
): Promise<string[]> {
  const rows = await prisma.message.findMany({
    where: {
      OR: [
        { id: parentMessageId },
        { threadId: parentMessageId },
      ],
      deletedAt: null,
    },
    select: { userId: true },
    distinct: ['userId'],
  });
  let recipients = rows
    .map((r) => r.userId)
    .filter((uid) => uid !== replyAuthorId);

  // 사적 채널이면 현재 멤버만 남김 (멤버 제거된 이전 작성자는 알림 X)
  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { isPrivate: true },
  });
  if (channel?.isPrivate && recipients.length > 0) {
    const members = await prisma.channelMember.findMany({
      where: { channelId, userId: { in: recipients } },
      select: { userId: true },
    });
    const memberIds = new Set(members.map((m) => m.userId));
    recipients = recipients.filter((uid) => memberIds.has(uid));
  }

  return recipients;
}
