// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useActivityUnreadBadge } from '../useActivityUnreadBadge';
import type { Socket } from 'socket.io-client';

function mockFetch(map: Record<string, unknown>) {
  return vi.fn(async (url: string) => ({
    ok: true,
    json: async () => map[Object.keys(map).find((k) => url.includes(k))!] ?? { data: [] },
  })) as unknown as typeof fetch;
}

const BASE_FETCH = {
  '/api/v1/unread': { data: [
    { channelId: 'c1', mentionCount: 2, classId: 'cls-1' },
    { channelId: 'c9', mentionCount: 5, classId: 'cls-OTHER' },
    { channelId: 'dm1', mentionCount: 3, classId: null },
  ] },
  '/api/v1/activity/threads': { data: [{ unread: true }, { unread: false }, { unread: true }] },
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
  it('인클래스 멘션 + DM + 안읽은 스레드 합산 (크로스클래스 제외)', async () => {
    vi.stubGlobal('fetch', mockFetch(BASE_FETCH));
    const { result } = renderHook(() => useActivityUnreadBadge({ classId: 'cls-1', enabled: true }));
    // 2 (in-class) + 3 (dm) + 2 (unread threads) = 7. cross-class 5 제외.
    await waitFor(() => expect(result.current).toBe(7));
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
});
