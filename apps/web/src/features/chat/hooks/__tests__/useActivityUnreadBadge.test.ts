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
    vi.stubGlobal('fetch', mockFetch(BASE_FETCH));
    const { result } = renderHook(() => useActivityUnreadBadge({ classId: 'cls-1', enabled: true }));
    // 멘션 2 (cls-1 && !isRead; m3 read·m4 cross 제외) + DM 3 (classId===null) + 스레드 2 = 7.
    await waitFor(() => expect(result.current).toBe(7));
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
});
