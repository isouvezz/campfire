import { prisma } from '@/lib/prisma';

/**
 * root(부모) 메시지에서 @user·@group으로 멘션된 사용자 = 스레드 팔로워(케이스1).
 * 그 글에 스레드 답글이 달리면 멘션됐던 사람도 THREAD_REPLY 알림을 받는다.
 * @all은 message.mentions JSON에 저장되지 않으므로(flag만 존재) 자연 제외 — 매 답글마다 전원 알림 노이즈 방지.
 * 그룹은 멤버로 확장. 답글 작성자 본인 제외. (사적채널 멤버 필터는 호출부가 union 후 일괄 적용)
 */
export async function computeRootMentionFollowers(
  parentMentions: unknown,
  replyAuthorId: string,
): Promise<string[]> {
  const list = Array.isArray(parentMentions) ? parentMentions : [];
  const userIds: string[] = [];
  const groupIds: string[] = [];
  for (const m of list) {
    if (!m || typeof m !== 'object') continue;
    const entry = m as { type?: string; userId?: string; groupId?: string };
    if (entry.type === 'user' && typeof entry.userId === 'string') userIds.push(entry.userId);
    else if (entry.type === 'group' && typeof entry.groupId === 'string') groupIds.push(entry.groupId);
  }
  let groupMemberIds: string[] = [];
  if (groupIds.length > 0) {
    const members = await prisma.groupMember.findMany({
      where: { groupId: { in: groupIds } },
      select: { userId: true },
    });
    groupMemberIds = members.map((m) => m.userId);
  }
  return Array.from(new Set([...userIds, ...groupMemberIds])).filter((uid) => uid !== replyAuthorId);
}

/**
 * 스레드 답글 알림 대상자 산출 — parent author + 다른 답글 작성자 (+ extraCandidateIds) union, 답글 작성자 본인 제외.
 * distinct userId 단일 쿼리로 N+1 회피.
 * extraCandidateIds: 케이스1 root 멘션 팔로워 등 추가 후보(사적채널 필터를 함께 받도록 union 후 필터).
 * 사적 채널(isPrivate=true)이면 현재 멤버만 남겨 멤버 제거된 이전 작성자 알림 누수 차단.
 */
export async function computeThreadReplyRecipients(
  parentMessageId: string,
  replyAuthorId: string,
  channelId: string,
  extraCandidateIds: string[] = [],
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
  let recipients = Array.from(new Set([...rows.map((r) => r.userId), ...extraCandidateIds]))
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
