// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useActivityUnreadBadge } from '../useActivityUnreadBadge';
import type { Socket } from 'socket.io-client';

// /api/v1/mentions는 서버가 classId로 스코프(M4). 목록 mock도 ?classId= 쿼리를 읽어 해당 클래스만
// 반환해 서버 동작 모사. 뱃지의 클라측 classId 필터는 방어선으로 남지만, 서버 스코프가 1차다.
function scopeMentions(url: string, data: { classId: string }[]): { classId: string }[] {
  const m = /[?&]classId=([^&]+)/.exec(url);
  if (!m) return data;
  const cid = decodeURIComponent(m[1]!);
  return data.filter((x) => x.classId === cid);
}

function respond(url: string, map: Record<string, unknown>) {
  const val = map[Object.keys(map).find((k) => url.includes(k))!] ?? { data: [] };
  if (url.includes('/api/v1/mentions')) {
    return { data: scopeMentions(url, (val as { data: { classId: string }[] }).data) };
  }
  return val;
}

function mockFetch(map: Record<string, unknown>) {
  return vi.fn(async (url: string) => ({
    ok: true,
    json: async () => respond(url, map),
  })) as unknown as typeof fetch;
}

const BASE_FETCH = {
  // 멘션 미읽음: 현재 클래스(cls-1) && isRead===false인 2건. cls-OTHER·isRead=true 제외.
  '/api/v1/mentions': { data: [
    { id: 'm1', classId: 'cls-1', isRead: false },
    { id: 'm2', classId: 'cls-1', isRead: false },
    { id: 'm3', classId: 'cls-1', isRead: true },
    { id: 'm4', classId: 'cls-OTHER', isRead: false },
  ] },
  '/api/v1/activity/threads': { data: [{ unread: true }, { unread: false }, { unread: true }] },
  // DM은 classId===null만 합산(현재 클래스 비-DM 멘션은 /mentions가 담당).
  '/api/v1/unread': { data: [
    { channelId: 'c1', mentionCount: 2, classId: 'cls-1' },
    { channelId: 'c9', mentionCount: 5, classId: 'cls-OTHER' },
    { channelId: 'dm1', mentionCount: 3, classId: null },
  ] },
};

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

beforeEach(() => vi.unstubAllGlobals());

describe('useActivityUnreadBadge', () => {
  it('인클래스 멘션(isRead 기반) + DM + 안읽은 스레드 합산 (크로스클래스 제외)', async () => {
    const fetchMock = mockFetch(BASE_FETCH);
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useActivityUnreadBadge({ classId: 'cls-1', enabled: true }));
    // 멘션 2 (cls-1 && !isRead; m3 read·m4 cross 제외) + DM 3 (classId===null) + 스레드 2 = 7.
    await waitFor(() => expect(result.current).toBe(7));
    // M4: 멘션 카운트도 서버 classId 스코프(목록과 동일 권위) — URL에 classId 전달 확인.
    const mentionsUrl = (fetchMock as ReturnType<typeof vi.fn>).mock.calls
      .map((c) => c[0] as string).find((u) => u.includes('/api/v1/mentions'));
    expect(mentionsUrl).toContain('classId=cls-1');
  });

  it('멘션 부분은 /mentions(isRead) 권위 — /unread의 인클래스 mentionCount는 멘션에 합산 안 함', async () => {
    // /unread.cls-1.mentionCount=99여도 멘션 합산은 /mentions의 isRead===false 2건만.
    const FETCH = {
      ...BASE_FETCH,
      '/api/v1/unread': { data: [
        { channelId: 'c1', mentionCount: 99, classId: 'cls-1' },
        { channelId: 'dm1', mentionCount: 3, classId: null },
      ] },
    };
    vi.stubGlobal('fetch', mockFetch(FETCH));
    const { result } = renderHook(() => useActivityUnreadBadge({ classId: 'cls-1', enabled: true }));
    // 멘션 2 + DM 3 + 스레드 2 = 7 (99는 무시 — lastReadAt 발산 제거).
    await waitFor(() => expect(result.current).toBe(7));
  });

  it('connect 재연결 → load 재호출 (재동기화)', async () => {
    const fetchMock = mockFetch(BASE_FETCH);
    vi.stubGlobal('fetch', fetchMock);
    const socket = makeSocket();
    const { result } = renderHook(() =>
      useActivityUnreadBadge({ classId: 'cls-1', enabled: true, socket, currentUserId: 'u1' }),
    );
    await waitFor(() => expect(result.current).toBe(7));
    const callsBefore = (fetchMock as ReturnType<typeof vi.fn>).mock.calls.length;
    act(() => { socket.emit('connect'); });
    await waitFor(() =>
      expect((fetchMock as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(callsBefore),
    );
  });

  it('chat:message:received 멘션 → load 재호출 (뱃지 즉시 갱신)', async () => {
    const fetchMock = mockFetch(BASE_FETCH);
    vi.stubGlobal('fetch', fetchMock);
    const socket = makeSocket();
    const { result } = renderHook(() =>
      useActivityUnreadBadge({ classId: 'cls-1', enabled: true, socket, currentUserId: 'u1' }),
    );
    await waitFor(() => expect(result.current).toBe(7));
    const callsBefore = (fetchMock as ReturnType<typeof vi.fn>).mock.calls.length;

    act(() => {
      socket.emit('chat:message:received', { mentionedUserIds: ['u1'], channelId: 'c1' });
    });
    await waitFor(() =>
      expect((fetchMock as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(callsBefore),
    );
  });

  it('chat:message:received DM → load 재호출', async () => {
    const fetchMock = mockFetch(BASE_FETCH);
    vi.stubGlobal('fetch', fetchMock);
    const socket = makeSocket();
    const { result } = renderHook(() =>
      useActivityUnreadBadge({ classId: 'cls-1', enabled: true, socket, currentUserId: 'u1' }),
    );
    await waitFor(() => expect(result.current).toBe(7));
    const callsBefore = (fetchMock as ReturnType<typeof vi.fn>).mock.calls.length;

    act(() => {
      socket.emit('chat:message:received', { isDirectMessage: true, channelId: 'dm1' });
    });
    await waitFor(() =>
      expect((fetchMock as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(callsBefore),
    );
  });

  it('campfire:read-mentions-changed 이벤트 → load 재호출 (뱃지 감소)', async () => {
    const fetchMock = mockFetch(BASE_FETCH);
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useActivityUnreadBadge({ classId: 'cls-1', enabled: true }));
    await waitFor(() => expect(result.current).toBe(7));
    const callsBefore = (fetchMock as ReturnType<typeof vi.fn>).mock.calls.length;

    act(() => { window.dispatchEvent(new Event('campfire:read-mentions-changed')); });
    await waitFor(() =>
      expect((fetchMock as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(callsBefore),
    );
  });

  describe('소켓/이벤트 구동 로드 디바운스(버스트 fetch 증폭 방지)', () => {
    // 뱃지 load는 3 fetch(/mentions·/activity/threads·/unread)를 동시에 쏜다.
    it('연속 chat:message:received 버스트는 디바운스 후 load 1회로 합쳐진다', async () => {
      vi.useFakeTimers();
      try {
        const fetchMock = mockFetch(BASE_FETCH);
        vi.stubGlobal('fetch', fetchMock);
        const socket = makeSocket();
        renderHook(() =>
          useActivityUnreadBadge({ classId: 'cls-1', enabled: true, socket, currentUserId: 'u1' }),
        );
        await act(async () => { await vi.advanceTimersByTimeAsync(0); });
        const initialCalls = (fetchMock as ReturnType<typeof vi.fn>).mock.calls.length;
        expect(initialCalls).toBe(3);

        act(() => {
          for (let i = 0; i < 5; i++) {
            socket.emit('chat:message:received', { mentionedUserIds: ['u1'], channelId: 'c1' });
          }
        });
        // 창 내 추가 fetch 없음.
        await act(async () => { await vi.advanceTimersByTimeAsync(299); });
        expect((fetchMock as ReturnType<typeof vi.fn>).mock.calls.length).toBe(initialCalls);
        // 창 경과 후 load 1회 = +3 fetch(5회가 아님).
        await act(async () => { await vi.advanceTimersByTimeAsync(1); });
        await act(async () => { await vi.advanceTimersByTimeAsync(0); });
        expect((fetchMock as ReturnType<typeof vi.fn>).mock.calls.length).toBe(initialCalls + 3);
      } finally {
        vi.useRealTimers();
      }
    });

    it('초기 mount load는 디바운스 없이 즉시 발화', async () => {
      vi.useFakeTimers();
      try {
        const fetchMock = mockFetch(BASE_FETCH);
        vi.stubGlobal('fetch', fetchMock);
        renderHook(() => useActivityUnreadBadge({ classId: 'cls-1', enabled: true }));
        await act(async () => { await vi.advanceTimersByTimeAsync(0); });
        expect((fetchMock as ReturnType<typeof vi.fn>).mock.calls.length).toBe(3);
      } finally {
        vi.useRealTimers();
      }
    });

    it('언마운트 시 대기 중 타이머 정리 — 이후 추가 fetch 없음', async () => {
      vi.useFakeTimers();
      try {
        const fetchMock = mockFetch(BASE_FETCH);
        vi.stubGlobal('fetch', fetchMock);
        const socket = makeSocket();
        const { unmount } = renderHook(() =>
          useActivityUnreadBadge({ classId: 'cls-1', enabled: true, socket, currentUserId: 'u1' }),
        );
        await act(async () => { await vi.advanceTimersByTimeAsync(0); });
        const initialCalls = (fetchMock as ReturnType<typeof vi.fn>).mock.calls.length;
        expect(initialCalls).toBe(3);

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
