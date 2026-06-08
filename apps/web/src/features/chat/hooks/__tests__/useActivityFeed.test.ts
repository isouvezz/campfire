// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useActivityFeed } from '../useActivityFeed';

function mockFetch(map: Record<string, unknown>) {
  return vi.fn(async (url: string) => ({
    ok: true, json: async () => map[Object.keys(map).find((k) => url.includes(k))!] ?? { data: [] },
  })) as unknown as typeof fetch;
}

beforeEach(() => vi.unstubAllGlobals());

describe('useActivityFeed', () => {
  it('mention 탭: /mentions 호출 + 현재 classId만 필터', async () => {
    vi.stubGlobal('fetch', mockFetch({
      '/api/v1/mentions': { data: [
        { id: 'm1', kind: 'user', channelId: 'c1', channelName: 'a', classId: 'cls-1', channelType: 'TEXT', userId: 'u', userName: 'x', content: 'hi', threadId: null, createdAt: '2026-06-08T01:00:00Z' },
        { id: 'm2', kind: 'user', channelId: 'c9', channelName: 'b', classId: 'cls-OTHER', channelType: 'TEXT', userId: 'u', userName: 'y', content: 'no', threadId: null, createdAt: '2026-06-08T02:00:00Z' },
      ] },
    }));
    const { result } = renderHook(() => useActivityFeed({ tab: 'mention', classId: 'cls-1', enabled: true }));
    await waitFor(() => expect(result.current.items.length).toBe(1));
    expect(result.current.items[0]).toMatchObject({ type: 'mention', refMessageId: 'm1' });
  });

  it('all 탭: 3개 소스 병합', async () => {
    vi.stubGlobal('fetch', mockFetch({
      '/api/v1/mentions': { data: [{ id: 'm1', kind: 'user', channelId: 'c1', channelName: 'a', classId: 'cls-1', channelType: 'TEXT', userId: 'u', userName: 'x', content: 'hi', threadId: null, createdAt: '2026-06-08T01:00:00Z' }] },
      '/api/v1/activity/threads': { data: [{ rootId: 'r1', channelId: 'c1', channelName: 'a', root: { id: 'r1', userId: 'u3', userName: 'z', content: 'k', createdAt: '2026-06-08T00:00:00Z' }, replyCount: 1, lastReplyAt: '2026-06-08T03:00:00Z', participants: [], unread: true }], meta: { nextCursor: null } },
      '/api/v1/dm': { data: [{ channelId: 'dm1', otherUser: { id: 'u5', name: 'm', avatarUrl: null }, lastMessage: { content: 'yo', createdAt: '2026-06-08T02:00:00Z' }, lastMessageAt: '2026-06-08T02:00:00Z', unread: false }] },
    }));
    const { result } = renderHook(() => useActivityFeed({ tab: 'all', classId: 'cls-1', enabled: true }));
    await waitFor(() => expect(result.current.items.length).toBe(3));
    expect(result.current.items.map((i) => i.type)).toEqual(['thread', 'dm', 'mention']);
  });

  it('fetch 실패 시 error=true', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({}) })) as unknown as typeof fetch);
    const { result } = renderHook(() => useActivityFeed({ tab: 'dm', classId: 'cls-1', enabled: true }));
    await waitFor(() => expect(result.current.error).toBe(true));
    expect(result.current.items).toEqual([]);
  });
});
