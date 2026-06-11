// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useMessages } from '../useMessages';
import type { Socket } from 'socket.io-client';

// /Toast useToast 의존 — 가벼운 stub.
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

// 핸들러를 캡쳐하고 임의 이벤트를 발사할 수 있는 경량 socket mock.
function makeSocket() {
  const handlers = new Map<string, ((p: unknown) => void)[]>();
  const socket = {
    connected: true,
    on: vi.fn((event: string, cb: (p: unknown) => void) => {
      const list = handlers.get(event) ?? [];
      list.push(cb);
      handlers.set(event, list);
    }),
    off: vi.fn((event: string, cb: (p: unknown) => void) => {
      const list = handlers.get(event) ?? [];
      handlers.set(event, list.filter((h) => h !== cb));
    }),
    emit: vi.fn(),
  } as unknown as Socket;
  const fire = (event: string, payload: unknown) => {
    for (const cb of handlers.get(event) ?? []) cb(payload);
  };
  return { socket, fire };
}

function okFetch(data: unknown[] = []) {
  return vi.fn(async () => ({
    ok: true,
    json: async () => ({ data, meta: { pagination: { nextCursor: null, hasMore: false }, targetIndex: 0, hasMoreBefore: false, hasMoreAfter: false } }),
  })) as unknown as typeof fetch;
}

beforeEach(() => {
  global.fetch = okFetch();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('useMessages — thread-replied dispatch (L1)', () => {
  it('메인(비임베드) 인스턴스는 thread-replied window 이벤트를 1회 dispatch', async () => {
    const { socket, fire } = makeSocket();
    const spy = vi.fn();
    window.addEventListener('thread-replied', spy);

    renderHook(() => useMessages('ch-1', socket, { id: 'u-1', name: 'a' }));
    await waitFor(() => expect((socket.on as ReturnType<typeof vi.fn>).mock.calls.some((c) => c[0] === 'chat:thread:replied')).toBe(true));

    act(() => fire('chat:thread:replied', { parentMessageId: 'p-1' }));
    expect(spy).toHaveBeenCalledTimes(1);

    window.removeEventListener('thread-replied', spy);
  });

  it('임베드 인스턴스는 thread-replied window 이벤트를 dispatch하지 않음', async () => {
    const { socket, fire } = makeSocket();
    const spy = vi.fn();
    window.addEventListener('thread-replied', spy);

    renderHook(() => useMessages('ch-1', socket, { id: 'u-1', name: 'a' }, null, null, true));
    await waitFor(() => expect((socket.on as ReturnType<typeof vi.fn>).mock.calls.some((c) => c[0] === 'chat:thread:replied')).toBe(true));

    act(() => fire('chat:thread:replied', { parentMessageId: 'p-1' }));
    expect(spy).not.toHaveBeenCalled();

    window.removeEventListener('thread-replied', spy);
  });
});

describe('useMessages — 채널 룸 가입/이탈 (TASK-6316)', () => {
  it('마운트 시 chat:channel:join을 emit한다', async () => {
    const { socket } = makeSocket();
    renderHook(() => useMessages('ch-1', socket, { id: 'u-1', name: 'a' }));
    await waitFor(() =>
      expect((socket.emit as ReturnType<typeof vi.fn>).mock.calls.some((c) => c[0] === 'chat:channel:join' && c[1] === 'ch-1')).toBe(true),
    );
  });

  it('언마운트(채널 이탈) 시 chat:channel:leave를 emit하지 않는다 — 백그라운드 안읽음 수신 유지', async () => {
    const { socket } = makeSocket();
    const { unmount } = renderHook(() => useMessages('ch-1', socket, { id: 'u-1', name: 'a' }));
    await waitFor(() =>
      expect((socket.emit as ReturnType<typeof vi.fn>).mock.calls.some((c) => c[0] === 'chat:channel:join')).toBe(true),
    );
    unmount();
    expect((socket.emit as ReturnType<typeof vi.fn>).mock.calls.some((c) => c[0] === 'chat:channel:leave')).toBe(false);
  });
});

describe('useMessages — loadContext 오류 폴백 (L2)', () => {
  it('context fetch가 !res.ok(403)이면 fetchError=true', async () => {
    global.fetch = vi.fn(async () => ({ ok: false, status: 403, json: async () => ({}) })) as unknown as typeof fetch;
    const { socket } = makeSocket();

    const { result } = renderHook(() => useMessages('ch-1', socket, { id: 'u-1', name: 'a' }, 'msg-403'));

    await waitFor(() => expect(result.current.fetchError).toBe(true));
    expect(result.current.isLoading).toBe(false);
  });

  it('context fetch가 정상이면 fetchError=false', async () => {
    global.fetch = okFetch([{ id: 'msg-1', channelId: 'ch-1', userId: 'u-2', userName: 'b', content: 'hi', createdAt: '2026-06-08T00:00:00Z', updatedAt: '2026-06-08T00:00:00Z' }]);
    const { socket } = makeSocket();

    const { result } = renderHook(() => useMessages('ch-1', socket, { id: 'u-1', name: 'a' }, 'msg-1'));

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.fetchError).toBe(false);
  });
});
