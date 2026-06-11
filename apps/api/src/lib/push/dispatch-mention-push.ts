/**
 * 멘션/DM/ALL-구독 네이티브 푸시 발송 — 소켓(chat-handler)과 REST(web) 두 경로가 공유하는 단일 로직.
 *
 * 과거 REST 경로(첨부·오프라인)가 이 로직을 갖지 못해 @all·첨부 멘션의 푸시가 통째로 누락됐다.
 * 두 경로가 다시 갈라지지 않도록 발송 책임을 여기 한 곳에 모은다. web은 별도 프로세스라 직접
 * 호출하지 못하므로 socket.io serverSideEmit('push:request')으로 위임하고, api가 이 함수를 실행한다.
 */
import { prisma } from '../prisma.js';
import { buildPushPayload } from './payload.js';
import { sendPushToUsers } from './index.js';
import { mergeAllSubscribers } from './all-fanout.js';
import { excludeMutedRecipients } from './mute-filter.js';

export interface MentionPushRequest {
  channelId: string;
  senderId: string;
  senderName: string;
  content: string;
  classId: string | null;
  isDirectMessage: boolean;
  /** 멘션/@all/DM 수신자 (발신자 제외, 채널 가시성으로 이미 필터됨). 멘션 제목으로 발송. */
  mentionRecipientIds: string[];
  /**
   * 멘션이 아닌 일반 수신자(예: 어드민 공지 브로드캐스트의 채널 전원). ALL-구독자와 동일하게
   * '일반 메시지' 제목(mentioned:false)으로 발송되며, 차단·끄기(NONE)·DND 필터는 동일 적용.
   */
  extraRecipientIds?: string[];
  /**
   * true면 채널 ALL-구독자 자동 푸시를 생략하고 mentionRecipientIds에게만 발송.
   * 스레드 답글 멘션용 — 답글마다 채널 ALL-구독자 전원을 푸시하면 노이즈라 멘션 대상만 보낸다.
   */
  skipAllSubscribers?: boolean;
}

/**
 * 멘션 수신자 + 채널 ALL-구독자를 합쳐 푸시 발송. 차단·끄기(NONE)는 제외하고,
 * 멘션/DM 그룹과 ALL-전용 그룹의 제목·뱃지를 분리한다. (chat-handler에서 추출 — 동작 동일.)
 */
export async function dispatchMentionPush(input: MentionPushRequest): Promise<void> {
  const { channelId, senderId, senderName, content, classId, isDirectMessage, mentionRecipientIds } = input;
  const extraRecipientIds = (input.extraRecipientIds ?? []).filter((id) => id !== senderId);

  // 이 채널을 '전체(ALL)'로 설정한 구독자 — 멘션 없어도 푸시(발신자 제외).
  // skipAllSubscribers(스레드 답글 멘션)면 ALL-구독자 푸시 생략 — 멘션 대상만 발송.
  const allSubRows = input.skipAllSubscribers
    ? []
    : await prisma.channelNotificationSetting.findMany({
        where: { channelId, level: 'ALL', userId: { not: senderId } },
        select: { userId: true },
      });
  // ALL-구독자는 현재 채널 접근권(클래스 enrollment)을 재확인 — 클래스에서 빠진 뒤에도 과거 ALL 설정이
  // 남아 공개 채널 푸시를 계속 받던 갭 차단. (멘션 수신자는 fanout이 이미 가시성으로 필터함.)
  let allSubIds = allSubRows.map((r) => r.userId);
  if (classId && allSubIds.length > 0) {
    const enrolled = await prisma.enrollment.findMany({
      where: { classId, userId: { in: allSubIds } },
      select: { userId: true },
    });
    const enrolledSet = new Set(enrolled.map((e) => e.userId));
    allSubIds = allSubIds.filter((id) => enrolledSet.has(id));
  }
  // 멘션 + ALL-구독자 + 일반(extra) 수신자 합집합. extra는 멘션셋에 없으므로 ALL-전용 그룹(일반 제목)으로 발송.
  const pushRecipientIds = Array.from(new Set([
    ...mergeAllSubscribers(mentionRecipientIds, allSubIds),
    ...extraRecipientIds,
  ]));
  if (pushRecipientIds.length === 0) return;

  // 발신자를 차단한 수신자는 푸시 대상에서 제외 (단일 쿼리 — @all 대량 멘션 N+1 회피).
  const blockedRows = await prisma.userBlock.findMany({
    where: { blockedId: senderId, blockerId: { in: pushRecipientIds } },
    select: { blockerId: true },
  });
  const blockedBySet = new Set(blockedRows.map((r) => r.blockerId));
  const finalPushIds = pushRecipientIds.filter((uid) => !blockedBySet.has(uid));
  if (finalPushIds.length === 0) return;

  // 이 채널을 '끄기(NONE)'로 설정한 수신자는 푸시 제외 (차단 필터와 동일하게 단일 쿼리).
  const mutedRows = await prisma.channelNotificationSetting.findMany({
    where: { channelId, userId: { in: finalPushIds }, level: 'NONE' },
    select: { userId: true },
  });
  const notifyPushIds = excludeMutedRecipients(finalPushIds, new Set(mutedRows.map((r) => r.userId)));
  if (notifyPushIds.length === 0) return;

  // 멘션/DM 수신자와 'ALL' 전용 구독자를 분리 — 제목("멘션했습니다" vs 일반)과 뱃지를 다르게.
  const mentionSet = new Set(mentionRecipientIds);
  const mentionPushIds = notifyPushIds.filter((id) => mentionSet.has(id));
  const allOnlyPushIds = notifyPushIds.filter((id) => !mentionSet.has(id));

  // 뱃지 = 수신자별 미읽음 멘션 수(groupBy 1회).
  const unread = await prisma.notification.groupBy({
    by: ['userId'],
    where: { userId: { in: notifyPushIds }, isRead: false },
    _count: { _all: true },
  });
  const realUnread = new Map(unread.map((u) => [u.userId, u._count._all]));
  const base = { userName: senderName, content, channelId, classId, isDirectMessage };

  // 멘션/DM 그룹 — fanout이 notification 이미 생성, 없으면 기본 1(기존 동작).
  if (mentionPushIds.length > 0) {
    await sendPushToUsers(mentionPushIds, buildPushPayload({ ...base, mentioned: true }), realUnread);
  }
  // ALL 전용 그룹 — 일반 제목, 뱃지는 실제 미읽음(없으면 0 — 기존 뱃지를 1로 덮지 않음).
  if (allOnlyPushIds.length > 0) {
    const allBadge = new Map(allOnlyPushIds.map((id) => [id, realUnread.get(id) ?? 0]));
    await sendPushToUsers(allOnlyPushIds, buildPushPayload({ ...base, mentioned: false }), allBadge);
  }
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

// 정상 발신자(web 라우트)는 클래스 인원(피크 100명 내외)으로 자연 제한되지만, 프로세스 경계를
// 넘어온 페이로드라 방어적으로 상한을 둔다(redis 신뢰경계 침해 시 대량 쿼리·발송 차단).
const MAX_PUSH_RECIPIENTS = 2000;

/** serverSideEmit('push:request')로 web에서 넘어온 페이로드를 검증 후 발송 위임. */
export async function handleMentionPushRequest(raw: unknown): Promise<void> {
  if (typeof raw !== 'object' || raw === null) {
    console.error('[push:request] invalid payload (not object)');
    return;
  }
  const r = raw as Record<string, unknown>;
  if (
    typeof r['channelId'] !== 'string' ||
    typeof r['senderId'] !== 'string' ||
    typeof r['senderName'] !== 'string' ||
    typeof r['content'] !== 'string' ||
    (typeof r['classId'] !== 'string' && r['classId'] !== null) ||
    typeof r['isDirectMessage'] !== 'boolean' ||
    !isStringArray(r['mentionRecipientIds']) ||
    (r['extraRecipientIds'] !== undefined && !isStringArray(r['extraRecipientIds'])) ||
    (r['skipAllSubscribers'] !== undefined && typeof r['skipAllSubscribers'] !== 'boolean')
  ) {
    console.error('[push:request] invalid payload shape');
    return;
  }
  const extraRecipientIds = (r['extraRecipientIds'] as string[] | undefined) ?? [];
  if (r['mentionRecipientIds'].length + extraRecipientIds.length > MAX_PUSH_RECIPIENTS) {
    console.error(`[push:request] recipients over cap (${r['mentionRecipientIds'].length + extraRecipientIds.length})`);
    return;
  }
  await dispatchMentionPush({
    channelId: r['channelId'],
    senderId: r['senderId'],
    senderName: r['senderName'],
    content: r['content'],
    classId: r['classId'] as string | null,
    isDirectMessage: r['isDirectMessage'],
    mentionRecipientIds: r['mentionRecipientIds'],
    extraRecipientIds,
    skipAllSubscribers: r['skipAllSubscribers'] as boolean | undefined,
  });
}
