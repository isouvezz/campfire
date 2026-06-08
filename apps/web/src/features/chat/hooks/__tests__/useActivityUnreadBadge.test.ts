// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useActivityUnreadBadge } from '../useActivityUnreadBadge';

function mockFetch(map: Record<string, unknown>) {
  return vi.fn(async (url: string) => ({
    ok: true,
    json: async () => map[Object.keys(map).find((k) => url.includes(k))!] ?? { data: [] },
  })) as unknown as typeof fetch;
}

beforeEach(() => vi.unstubAllGlobals());

describe('useActivityUnreadBadge', () => {
  it('인클래스 멘션 + DM + 안읽은 스레드 합산 (크로스클래스 제외)', async () => {
    vi.stubGlobal('fetch', mockFetch({
      '/api/v1/unread': { data: [
        { channelId: 'c1', mentionCount: 2, classId: 'cls-1' },
        { channelId: 'c9', mentionCount: 5, classId: 'cls-OTHER' },
        { channelId: 'dm1', mentionCount: 3, classId: null },
      ] },
      '/api/v1/activity/threads': { data: [{ unread: true }, { unread: false }, { unread: true }] },
    }));
    const { result } = renderHook(() => useActivityUnreadBadge({ classId: 'cls-1', enabled: true }));
    // 2 (in-class) + 3 (dm) + 2 (unread threads) = 7. cross-class 5 제외.
    await waitFor(() => expect(result.current).toBe(7));
  });
});
