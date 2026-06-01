import { describe, it, expect } from 'vitest';
import { buildThreadList, type ThreadGroup, type ThreadParent } from '../build-thread-list';

const parents: ThreadParent[] = [
  { id: 'p1', content: '부모1', createdAt: '2026-06-01T00:00:00.000Z', author: { id: 'u1', name: 'A', avatarUrl: null } },
  { id: 'p2', content: '부모2', createdAt: '2026-06-01T01:00:00.000Z', author: { id: 'u2', name: 'B', avatarUrl: null } },
];

describe('buildThreadList', () => {
  it('groups 순서(최근 답글순)를 유지하고 답글수·마지막답글을 매핑한다', () => {
    const groups: ThreadGroup[] = [
      { threadId: 'p2', replyCount: 5, lastReplyAt: '2026-06-01T03:00:00.000Z' },
      { threadId: 'p1', replyCount: 2, lastReplyAt: '2026-06-01T02:00:00.000Z' },
    ];
    const out = buildThreadList(groups, parents);
    expect(out.map((t) => t.id)).toEqual(['p2', 'p1']);
    expect(out[0]).toMatchObject({ id: 'p2', replyCount: 5, lastReplyAt: '2026-06-01T03:00:00.000Z', content: '부모2' });
  });
  it('부모가 없는(삭제된) 그룹은 제외한다', () => {
    const groups: ThreadGroup[] = [
      { threadId: 'pX', replyCount: 1, lastReplyAt: '2026-06-01T05:00:00.000Z' },
      { threadId: 'p1', replyCount: 1, lastReplyAt: '2026-06-01T02:00:00.000Z' },
    ];
    const out = buildThreadList(groups, parents);
    expect(out.map((t) => t.id)).toEqual(['p1']);
  });
});
