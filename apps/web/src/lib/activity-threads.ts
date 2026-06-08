export interface ThreadAggRow {
  rootId: string; channelId: string; channelName: string;
  rootUserId: string; rootUserName: string; rootContent: string; rootCreatedAt: Date;
  replyCount: number; lastReplyAt: Date;
  participants: { id: string; name: string; avatarUrl: string | null }[]; unread: boolean;
  unreadNotificationIds: string[];
}
export interface ThreadItemOut {
  rootId: string; channelId: string; channelName: string;
  root: { id: string; userId: string; userName: string; content: string; createdAt: string };
  replyCount: number; lastReplyAt: string;
  participants: { id: string; name: string; avatarUrl: string | null }[]; unread: boolean;
  unreadNotificationIds: string[];
}

export function buildThreadItems(rows: ThreadAggRow[], limit: number): { items: ThreadItemOut[]; nextCursor: string | null } {
  const sorted = [...rows].sort((a, b) => b.lastReplyAt.getTime() - a.lastReplyAt.getTime());
  const page = sorted.slice(0, limit);
  const items = page.map((r) => ({
    rootId: r.rootId, channelId: r.channelId, channelName: r.channelName,
    root: { id: r.rootId, userId: r.rootUserId, userName: r.rootUserName, content: r.rootContent, createdAt: r.rootCreatedAt.toISOString() },
    replyCount: r.replyCount, lastReplyAt: r.lastReplyAt.toISOString(),
    participants: r.participants, unread: r.unread,
    unreadNotificationIds: r.unreadNotificationIds,
  }));
  const lastPage = page[page.length - 1];
  const nextCursor = sorted.length > limit && lastPage ? lastPage.lastReplyAt.toISOString() : null;
  return { items, nextCursor };
}
