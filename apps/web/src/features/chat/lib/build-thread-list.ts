export interface ThreadAuthor { id: string; name: string; avatarUrl: string | null; }
export interface ThreadParent { id: string; content: string; createdAt: string; author: ThreadAuthor; }
export interface ThreadGroup { threadId: string; replyCount: number; lastReplyAt: string; }
export interface ThreadListItem {
  id: string;
  content: string;
  author: ThreadAuthor;
  replyCount: number;
  lastReplyAt: string;
  createdAt: string;
}

/** groupBy 결과(최근 답글순) + 부모 메시지들을 머지. 부모 없는(삭제) 그룹은 제외, groups 순서 유지. */
export function buildThreadList(groups: ThreadGroup[], parents: ThreadParent[]): ThreadListItem[] {
  const byId = new Map(parents.map((p) => [p.id, p]));
  const out: ThreadListItem[] = [];
  for (const g of groups) {
    const p = byId.get(g.threadId);
    if (!p) continue;
    out.push({ id: p.id, content: p.content, author: p.author, replyCount: g.replyCount, lastReplyAt: g.lastReplyAt, createdAt: p.createdAt });
  }
  return out;
}
