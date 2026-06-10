// 내 활동 허브의 순수 로직: API 응답 → 정규화된 ActivityItem, 탭 병합/dedupe, 우측 상세 라우팅.
// UI/네트워크 없음 — 전부 단위 테스트 가능.

export interface MentionApiItem {
  id: string; kind: 'user' | 'group'; notificationId?: string; isRead?: boolean;
  channelId: string; channelName: string; classId: string; channelType: string;
  userId: string; userName: string; userAvatarUrl?: string | null;
  content: string; threadId: string | null; groupNames?: string[]; groupSlugs?: string[]; createdAt: string;
}
export interface ThreadApiItem {
  rootId: string; channelId: string; channelName: string;
  root: { id: string; userId: string; userName: string; content: string; createdAt: string };
  replyCount: number; lastReplyAt: string;
  participants: { id: string; name: string; avatarUrl?: string | null }[]; unread: boolean;
  unreadNotificationIds?: string[];
}
export interface DmApiItem {
  channelId: string; otherUser: { id: string; name: string; avatarUrl?: string | null };
  lastMessage: { id: string; content: string; createdAt: string } | null; lastMessageAt: string; unread: boolean;
}

interface ActivityItemBase { sortTime: number; unread: boolean; channelId: string; channelName?: string; }
export interface MentionActivityItem extends ActivityItemBase {
  type: 'mention'; refMessageId: string; threadId: string | null; notificationId?: string;
  author: { id: string; name: string; avatarUrl?: string | null }; content: string; isGroup: boolean;
  // /mentions API가 내려주는 채널 타입 — resolveChannelMeta 미스 시에도 ANNOUNCEMENT 게이팅·잠금 폴백에 사용.
  channelType: string;
}
export interface ThreadActivityItem extends ActivityItemBase {
  type: 'thread'; rootId: string;
  root: { id: string; userId: string; userName: string; content: string; createdAt: string };
  replyCount: number; participants: { id: string; name: string; avatarUrl?: string | null }[];
  unreadNotificationIds: string[];
}
export interface DmActivityItem extends ActivityItemBase {
  type: 'dm'; otherUser: { id: string; name: string; avatarUrl?: string | null }; lastMessageContent: string;
  // 허브에서 DM 읽음 영속화(POST /channels/:id/read)에 쓰는 마지막 메시지 id. 메시지 없으면 null.
  lastMessageId: string | null;
}
export type ActivityItem = MentionActivityItem | ThreadActivityItem | DmActivityItem;

export function normalizeMention(m: MentionApiItem): MentionActivityItem {
  return {
    type: 'mention', channelId: m.channelId, channelName: m.channelName,
    refMessageId: m.id, threadId: m.threadId, notificationId: m.notificationId,
    author: { id: m.userId, name: m.userName, avatarUrl: m.userAvatarUrl ?? null },
    content: m.content, isGroup: m.kind === 'group', channelType: m.channelType,
    sortTime: Date.parse(m.createdAt),
    unread: !(m.isRead ?? false),
  };
}

export function normalizeThread(t: ThreadApiItem): ThreadActivityItem {
  return {
    type: 'thread', channelId: t.channelId, channelName: t.channelName, rootId: t.rootId,
    root: t.root, replyCount: t.replyCount, participants: t.participants,
    sortTime: Date.parse(t.lastReplyAt), unread: t.unread,
    unreadNotificationIds: t.unreadNotificationIds ?? [],
  };
}

export function normalizeDm(d: DmApiItem): DmActivityItem {
  return {
    type: 'dm', channelId: d.channelId, otherUser: d.otherUser,
    lastMessageContent: d.lastMessage?.content ?? '',
    lastMessageId: d.lastMessage?.id ?? null,
    sortTime: Date.parse(d.lastMessageAt), unread: d.unread,
  };
}

export function activityDedupeKey(item: ActivityItem): string {
  switch (item.type) {
    case 'thread': return `thread:${item.rootId}`;
    case 'mention': return `mention:${item.refMessageId}`;
    case 'dm': return `dm:${item.channelId}`;
  }
}

function threadRootIds(items: ActivityItem[]): Set<string> {
  return new Set(items.filter((i): i is ThreadActivityItem => i.type === 'thread').map((i) => i.rootId));
}

export function mergeActivityItems(sources: ActivityItem[][]): ActivityItem[] {
  const flat = sources.flat();
  const roots = threadRootIds(flat);
  const seen = new Set<string>();
  const out: ActivityItem[] = [];
  for (const item of [...flat].sort((a, b) => b.sortTime - a.sortTime)) {
    if (item.type === 'mention' && item.threadId === null && roots.has(item.refMessageId)) continue;
    const key = activityDedupeKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

// unreadOnly=true면 unread 항목만 — 단, keepKeys에 든 키는 현재 unread 여부와 무관하게 유지한다.
// '읽지않은' 필터를 세션 스냅샷으로 동작시켜, 클릭으로 읽음 처리된 항목이 즉시 사라지지 않게 한다(L5).
export function filterUnread(
  items: ActivityItem[],
  unreadOnly: boolean,
  keepKeys?: Set<string>,
): ActivityItem[] {
  if (!unreadOnly) return items;
  return items.filter((i) => i.unread || (keepKeys?.has(activityDedupeKey(i)) ?? false));
}

export type DetailTarget =
  | { kind: 'thread'; threadRootId: string }
  | { kind: 'dm'; dmChannelId: string }
  | { kind: 'channel'; channelId: string; messageId: string };

export function resolveDetailKind(item: ActivityItem): DetailTarget {
  if (item.type === 'thread') return { kind: 'thread', threadRootId: item.rootId };
  if (item.type === 'dm') return { kind: 'dm', dmChannelId: item.channelId };
  // 멘션 → 채널 전체 채팅을 멘션 메시지로(스레드답글이면 부모 threadId로) 스크롤. 스레드 자동열기는 ActivityHub 담당.
  return { kind: 'channel', channelId: item.channelId, messageId: item.threadId ?? item.refMessageId };
}
