// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import type { Socket } from 'socket.io-client';
import { useActivityFeed } from '../useActivityFeed';

// /api/v1/mentions는 이제 서버가 classId로 스코프한다(M4). 목록 mock도 ?classId= 쿼리를 읽어
// 해당 클래스 항목만 반환해 서버 동작을 모사(클라 .filter 제거 후 회귀 방지).
function scopeMentions(url: string, data: { classId: string }[]): { classId: string }[] {
  const m = /[?&]classId=([^&]+)/.exec(url);
  if (!m) return data;
  const cid = decodeURIComponent(m[1]!);
  return data.filter((x) => x.classId === cid);
}

function respond(url: string, map: Record<string, unknown>) {
  const val = map[Object.keys(map).find((k) => url.includes(k))!] ?? { data: [] };
  if (url.includes('/api/v1/mentions')) {
    const v = val as { data: { classId: string }[] };
    return { data: scopeMentions(url, v.data) };
  }
  return val;
}

function mockFetch(map: Record<string, unknown>) {
  return vi.fn(async (url: string) => ({
    ok: true, json: async () => respond(url, map),
  })) as unknown as typeof fetch;
}

// URL에 `fail` 포함 시 ok:false로 거부, 그 외엔 map 응답. 소스별 디그레이드 검증용.
function mockFetchWithFailing(map: Record<string, unknown>, failUrls: string[]) {
  return vi.fn(async (url: string) => {
    if (failUrls.some((f) => url.includes(f))) return { ok: false, json: async () => ({}) };
    return { ok: true, json: async () => respond(url, map) };
  }) as unknown as typeof fetch;
}

function makeSocket() {
  const handlers: Record<string, ((...args: unknown[]) => void)[]> = {};
  return {
    on: vi.fn((event: string, cb: (...args: unknown[]) => void) => { (handlers[event] ??= []).push(cb); }),
    off: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
      handlers[event] = (handlers[event] ?? []).filter((h) => h !== cb);
    }),
    emit: (event: string, ...args: unknown[]) => { for (const h of handlers[event] ?? []) h(...args); },
  } as unknown as Socket & { emit: (e: string, ...a: unknown[]) => void };
}

const ALL_SOURCES = {
  '/api/v1/mentions': { data: [
    { id: 'm1', kind: 'user', notificationId: 'notif-m1', channelId: 'c1', channelName: 'a', classId: 'cls-1', channelType: 'TEXT', userId: 'u', userName: 'x', content: 'hi', threadId: null, createdAt: '2026-06-08T01:00:00Z' },
    { id: 'm2', kind: 'user', channelId: 'c9', channelName: 'b', classId: 'cls-OTHER', channelType: 'TEXT', userId: 'u', userName: 'y', content: 'no', threadId: null, createdAt: '2026-06-08T02:00:00Z' },
  ] },
  '/api/v1/activity/threads': { data: [{ rootId: 'r1', channelId: 'c1', channelName: 'a', root: { id: 'r1', userId: 'u3', userName: 'z', content: 'k', createdAt: '2026-06-08T00:00:00Z' }, replyCount: 1, lastReplyAt: '2026-06-08T03:00:00Z', participants: [], unread: true }], meta: { nextCursor: null } },
  '/api/v1/dm': { data: [{ channelId: 'dm1', otherUser: { id: 'u5', name: 'm', avatarUrl: null }, lastMessage: { id: 'mdm1', content: 'yo', createdAt: '2026-06-08T02:00:00Z' }, lastMessageAt: '2026-06-08T02:00:00Z', unread: false }] },
  '/api/v1/unread': { data: [] },
};

beforeEach(() => vi.unstubAllGlobals());

describe('useActivityFeed', () => {
  it('L6: 초기 isLoading=true (첫 페인트 빈상태 깜빡 방지)', () => {
    vi.stubGlobal('fetch', mockFetch(ALL_SOURCES));
    const { result } = renderHook(() => useActivityFeed({ tab: 'all', classId: 'cls-1', enabled: true }));
    expect(result.current.isLoading).toBe(true);
  });

  it('mention 탭: /mentions?classId= 서버 스코프 호출 + 현재 클래스만 (M4)', async () => {
    const fetchMock = mockFetch(ALL_SOURCES);
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useActivityFeed({ tab: 'mention', classId: 'cls-1', enabled: true }));
    await waitFor(() => expect(result.current.items.length).toBe(1));
    expect(result.current.items[0]).toMatchObject({ type: 'mention', refMessageId: 'm1' });
    // classId가 서버로 전달됐는지 확인(클라 필터가 아니라 서버 스코프).
    const mentionsUrl = (fetchMock as ReturnType<typeof vi.fn>).mock.calls
      .map((c) => c[0] as string).find((u) => u.includes('/api/v1/mentions'));
    expect(mentionsUrl).toContain('classId=cls-1');
    expect(mentionsUrl).toContain('limit=50');
  });

  it('all 탭: 3개 소스 병합', async () => {
    vi.stubGlobal('fetch', mockFetch(ALL_SOURCES));
    const { result } = renderHook(() => useActivityFeed({ tab: 'all', classId: 'cls-1', enabled: true }));
    await waitFor(() => expect(result.current.items.length).toBe(3));
    expect(result.current.items.map((i) => i.type)).toEqual(['thread', 'dm', 'mention']);
  });

  it('탭 전환 시 추가 fetch 없음 (소스 1회 fetch, 클라이언트 파생)', async () => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => respond(url, ALL_SOURCES),
    })) as unknown as typeof fetch;
    vi.stubGlobal('fetch', fetchMock);

    type Props = { tab: 'all' | 'mention' | 'thread' | 'dm' };
    const { result, rerender } = renderHook(
      ({ tab }: Props) => useActivityFeed({ tab, classId: 'cls-1', enabled: true }),
      { initialProps: { tab: 'all' } as Props },
    );
    await waitFor(() => expect(result.current.items.length).toBe(3));
    const callsBefore = (fetchMock as ReturnType<typeof vi.fn>).mock.calls.length;

    // 탭 전환 — fetch 추가 없이 items만 바뀌어야 함
    act(() => rerender({ tab: 'mention' }));
    await waitFor(() => expect(result.current.items.length).toBe(1));
    expect((fetchMock as ReturnType<typeof vi.fn>).mock.calls.length).toBe(callsBefore);
  });

  it('전체 소스 실패 시에만 error=true', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({}) })) as unknown as typeof fetch);
    const { result } = renderHook(() => useActivityFeed({ tab: 'dm', classId: 'cls-1', enabled: true }));
    await waitFor(() => expect(result.current.error).toBe(true));
    expect(result.current.items).toEqual([]);
  });

  it('M5: 한 소스(threads) 실패해도 나머지는 렌더되고 error=false', async () => {
    // /activity/threads만 실패 — mention·dm은 정상 렌더, error 안 띄움.
    vi.stubGlobal('fetch', mockFetchWithFailing(ALL_SOURCES, ['/api/v1/activity/threads']));
    const { result } = renderHook(() => useActivityFeed({ tab: 'all', classId: 'cls-1', enabled: true }));
    // mention 1(cls-1) + dm 1 = 2 (thread 0).
    await waitFor(() => expect(result.current.items.length).toBe(2));
    expect(result.current.error).toBe(false);
    expect(result.current.items.map((i) => i.type).sort()).toEqual(['dm', 'mention']);
  });

  it('M5: /unread만 실패해도 DM 목록은 유지(unread=false 폴백)', async () => {
    vi.stubGlobal('fetch', mockFetchWithFailing(ALL_SOURCES, ['/api/v1/unread']));
    const { result } = renderHook(() => useActivityFeed({ tab: 'dm', classId: 'cls-1', enabled: true }));
    await waitFor(() => expect(result.current.items.length).toBe(1));
    expect(result.current.error).toBe(false);
    expect(result.current.items[0]).toMatchObject({ type: 'dm', unread: false });
  });

  it('M1: markRead 성공 후 campfire:read-mentions-changed 디스패치', async () => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => respond(url, ALL_SOURCES),
    })) as unknown as typeof fetch;
    vi.stubGlobal('fetch', fetchMock);
    const onEvent = vi.fn();
    window.addEventListener('campfire:read-mentions-changed', onEvent);
    const { result } = renderHook(() => useActivityFeed({ tab: 'mention', classId: 'cls-1', enabled: true }));
    await waitFor(() => expect(result.current.items.length).toBe(1));
    const mentionItem = result.current.items[0]!;
    await act(async () => { await result.current.markRead(mentionItem); });
    expect(onEvent).toHaveBeenCalled();
    window.removeEventListener('campfire:read-mentions-changed', onEvent);
  });

  it('TASK-6241: DM markRead는 채널 read를 영속화(POST /channels/:id/read)하고 이벤트 디스패치', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return { ok: true, json: async () => respond(url, ALL_SOURCES) };
    }) as unknown as typeof fetch;
    vi.stubGlobal('fetch', fetchMock);
    const onEvent = vi.fn();
    window.addEventListener('campfire:read-mentions-changed', onEvent);
    const { result } = renderHook(() => useActivityFeed({ tab: 'dm', classId: 'cls-1', enabled: true }));
    await waitFor(() => expect(result.current.items.length).toBe(1));
    const dmItem = result.current.items[0]!;
    await act(async () => { await result.current.markRead(dmItem); });
    const readCall = calls.find((c) => c.url.includes('/api/v1/channels/dm1/read'));
    expect(readCall).toBeTruthy();
    expect(readCall!.init?.method).toBe('POST');
    expect(JSON.parse(String(readCall!.init?.body))).toMatchObject({ messageId: 'mdm1' });
    // 영속화돼야 배지(useActivityUnreadBadge)가 /unread 재조회로 DM 카운트를 떨어뜨림.
    expect(onEvent).toHaveBeenCalled();
    window.removeEventListener('campfire:read-mentions-changed', onEvent);
  });

  it('M2: chat:message:received 멘션 → load 재호출(디바운스 경과 후)', async () => {
    const fetchMock = mockFetch(ALL_SOURCES);
    vi.stubGlobal('fetch', fetchMock);
    const socket = makeSocket();
    const { result } = renderHook(() =>
      useActivityFeed({ tab: 'all', classId: 'cls-1', enabled: true, socket, currentUserId: 'u1' }),
    );
    await waitFor(() => expect(result.current.items.length).toBe(3));
    const before = (fetchMock as ReturnType<typeof vi.fn>).mock.calls.length;
    act(() => { socket.emit('chat:message:received', { mentionedUserIds: ['u1'], channelId: 'c1' }); });
    await waitFor(() =>
      expect((fetchMock as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(before),
    );
  });

  it('M3: connect 재연결 → load 재호출(디바운스 경과 후)', async () => {
    const fetchMock = mockFetch(ALL_SOURCES);
    vi.stubGlobal('fetch', fetchMock);
    const socket = makeSocket();
    const { result } = renderHook(() =>
      useActivityFeed({ tab: 'all', classId: 'cls-1', enabled: true, socket, currentUserId: 'u1' }),
    );
    await waitFor(() => expect(result.current.items.length).toBe(3));
    const before = (fetchMock as ReturnType<typeof vi.fn>).mock.calls.length;
    act(() => { socket.emit('connect'); });
    await waitFor(() =>
      expect((fetchMock as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(before),
    );
  });

  describe('소켓/이벤트 구동 로드 디바운스(버스트 fetch 증폭 방지)', () => {
    it('연속 chat:message:received 버스트는 디바운스 후 load 1회로 합쳐진다', async () => {
      vi.useFakeTimers();
      try {
        const fetchMock = mockFetch(ALL_SOURCES);
        vi.stubGlobal('fetch', fetchMock);
        const socket = makeSocket();
        renderHook(() =>
          useActivityFeed({ tab: 'all', classId: 'cls-1', enabled: true, socket, currentUserId: 'u1' }),
        );
        // 초기 mount load는 즉시 발화(디바운스 없음) — 3개 소스 fetch.
        await act(async () => { await vi.advanceTimersByTimeAsync(0); });
        const initialCalls = (fetchMock as ReturnType<typeof vi.fn>).mock.calls.length;
        expect(initialCalls).toBe(4);

        // 버스트: 5건 연속 멘션. 각 이벤트가 즉시 load()를 부르면 +15 fetch가 됐을 것.
        act(() => {
          for (let i = 0; i < 5; i++) {
            socket.emit('chat:message:received', { mentionedUserIds: ['u1'], channelId: 'c1' });
          }
        });
        // 디바운스 창(300ms) 내에는 추가 fetch가 없어야 한다(아직 트레일링 미발화).
        await act(async () => { await vi.advanceTimersByTimeAsync(299); });
        expect((fetchMock as ReturnType<typeof vi.fn>).mock.calls.length).toBe(initialCalls);

        // 창 경과 후 단 한 번의 load = +3 fetch(소스 3개), 5회가 아님.
        await act(async () => { await vi.advanceTimersByTimeAsync(1); });
        await act(async () => { await vi.advanceTimersByTimeAsync(0); });
        expect((fetchMock as ReturnType<typeof vi.fn>).mock.calls.length).toBe(initialCalls + 4);
      } finally {
        vi.useRealTimers();
      }
    });

    it('초기 mount load는 디바운스 없이 즉시 발화', async () => {
      vi.useFakeTimers();
      try {
        const fetchMock = mockFetch(ALL_SOURCES);
        vi.stubGlobal('fetch', fetchMock);
        renderHook(() => useActivityFeed({ tab: 'all', classId: 'cls-1', enabled: true }));
        // 타이머를 전혀 진행하지 않아도(=마이크로태스크만) 초기 fetch가 나가야 한다.
        await act(async () => { await vi.advanceTimersByTimeAsync(0); });
        // 초기 load = mentions·threads·dm·unread 4 fetch(fetchDms가 /dm+/unread 2회).
        expect((fetchMock as ReturnType<typeof vi.fn>).mock.calls.length).toBe(4);
      } finally {
        vi.useRealTimers();
      }
    });

    it('언마운트 시 대기 중 타이머 정리 — 이후 추가 fetch 없음', async () => {
      vi.useFakeTimers();
      try {
        const fetchMock = mockFetch(ALL_SOURCES);
        vi.stubGlobal('fetch', fetchMock);
        const socket = makeSocket();
        const { unmount } = renderHook(() =>
          useActivityFeed({ tab: 'all', classId: 'cls-1', enabled: true, socket, currentUserId: 'u1' }),
        );
        await act(async () => { await vi.advanceTimersByTimeAsync(0); });
        const initialCalls = (fetchMock as ReturnType<typeof vi.fn>).mock.calls.length;
        expect(initialCalls).toBe(4);

        // 트레일링 타이머 예약 후, 창 경과 전에 언마운트 → 예약된 load가 실행되면 안 됨.
        act(() => { socket.emit('chat:message:received', { mentionedUserIds: ['u1'], channelId: 'c1' }); });
        act(() => { unmount(); });
        await act(async () => { await vi.advanceTimersByTimeAsync(500); });
        expect((fetchMock as ReturnType<typeof vi.fn>).mock.calls.length).toBe(initialCalls);
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
