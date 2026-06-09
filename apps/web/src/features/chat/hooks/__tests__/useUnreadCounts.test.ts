// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useUnreadCounts } from '../useUnreadCounts';

const UNREAD_DATA = {
  data: [
    { channelId: 'c1', hasUnread: true, mentionCount: 2, classId: 'cls-1' },
  ],
};

function mockFetch(): typeof fetch {
  return vi.fn(async (url: string) => ({
    ok: true,
    json: async () => (url.includes('/api/v1/unread') ? UNREAD_DATA : { data: { ok: true } }),
  })) as unknown as typeof fetch;
}

function unreadCalls(fetchMock: typeof fetch): number {
  return (fetchMock as ReturnType<typeof vi.fn>).mock.calls
    .filter((c) => String(c[0]).includes('/api/v1/unread')).length;
}

beforeEach(() => vi.unstubAllGlobals());

describe('useUnreadCounts', () => {
  it('campfire:read-mentions-changed 이벤트 → /unread 재조회 (사이드바 @카운트 동기화)', async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    const { result, unmount } = renderHook(() => useUnreadCounts(null, null, 'u-1'));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    const before = unreadCalls(fetchMock);

    act(() => { window.dispatchEvent(new Event('campfire:read-mentions-changed')); });
    await waitFor(() => expect(unreadCalls(fetchMock)).toBeGreaterThan(before));
    // 언마운트로 대기 중 디바운스 타이머 정리 — 다음(가짜 타이머) 테스트로의 real-timer 누수 방지.
    act(() => { unmount(); });
  });

  it('markAsRead → /read POST + campfire:read-mentions-changed 디스패치 (허브 알림)', async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal('fetch', fetchMock);
    const onEvent = vi.fn();
    window.addEventListener('campfire:read-mentions-changed', onEvent);
    const { result, unmount } = renderHook(() => useUnreadCounts(null, null, 'u-1'));
    await waitFor(() => expect(result.current.loaded).toBe(true));

    await act(async () => { await result.current.markAsRead('c1', 'm-9'); });

    const readPost = (fetchMock as ReturnType<typeof vi.fn>).mock.calls
      .find((c) => String(c[0]).includes('/api/v1/channels/c1/read'));
    expect(readPost).toBeTruthy();
    expect(onEvent).toHaveBeenCalled();
    window.removeEventListener('campfire:read-mentions-changed', onEvent);
    // 언마운트로 대기 중 디바운스 타이머 정리(다음 가짜 타이머 테스트 누수 방지).
    act(() => { unmount(); });
  });

  it('연속 read-mentions-changed 버스트는 디바운스로 1회 재조회로 합쳐진다', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = mockFetch();
      vi.stubGlobal('fetch', fetchMock);
      renderHook(() => useUnreadCounts(null, null, 'u-1'));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      const before = unreadCalls(fetchMock);

      act(() => {
        for (let i = 0; i < 5; i++) window.dispatchEvent(new Event('campfire:read-mentions-changed'));
      });
      // 창 내 추가 조회 없음.
      await act(async () => { await vi.advanceTimersByTimeAsync(299); });
      expect(unreadCalls(fetchMock)).toBe(before);
      // 창 경과 후 1회만.
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(unreadCalls(fetchMock)).toBe(before + 1);
    } finally {
      vi.useRealTimers();
    }
  });
});
