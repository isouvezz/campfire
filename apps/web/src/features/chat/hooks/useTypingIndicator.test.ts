// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Socket } from 'socket.io-client';
import { useTypingIndicator } from './useTypingIndicator';

function createMockSocket() {
  const handlers = new Map<string, Set<(payload?: unknown) => void>>();
  const emitted: Array<{ event: string; arg: unknown }> = [];
  const socket = {
    connected: true,
    on(e: string, fn: (payload?: unknown) => void) {
      let s = handlers.get(e); if (!s) { s = new Set(); handlers.set(e, s); } s.add(fn); return socket;
    },
    off(e: string, fn: (payload?: unknown) => void) { handlers.get(e)?.delete(fn); return socket; },
    emit(e: string, arg: unknown) { emitted.push({ event: e, arg }); return socket; },
  } as unknown as Socket;
  return {
    socket,
    emitted,
    trigger: (e: string, payload?: unknown) => handlers.get(e)?.forEach((fn) => fn(payload)),
    starts: () => emitted.filter((x) => x.event === 'chat:typing:start').length,
    stops: () => emitted.filter((x) => x.event === 'chat:typing:stop').length,
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useTypingIndicator — 발신 타이밍', () => {
  it('start는 REFRESH_MS(2s) 쓰로틀: 연속 호출해도 2초 내 1회', () => {
    const m = createMockSocket();
    const { result } = renderHook(() => useTypingIndicator('ch1', m.socket));
    act(() => { result.current.emitTyping(); });
    expect(m.starts()).toBe(1);
    act(() => { vi.advanceTimersByTime(1000); result.current.emitTyping(); });
    expect(m.starts()).toBe(1); // 2s 미만 → 쓰로틀
    act(() => { vi.advanceTimersByTime(1100); result.current.emitTyping(); });
    expect(m.starts()).toBe(2); // 2s 경과 → 재발신
  });

  it('idle-stop: 마지막 입력 후 3s 무입력이면 stop 자동 발신', () => {
    const m = createMockSocket();
    const { result } = renderHook(() => useTypingIndicator('ch1', m.socket));
    act(() => { result.current.emitTyping(); });
    expect(m.stops()).toBe(0);
    act(() => { vi.advanceTimersByTime(3000); });
    expect(m.stops()).toBe(1); // idle-stop 발화
  });

  it('계속 입력하면 idle-stop이 재무장되어 stop 안 나감', () => {
    const m = createMockSocket();
    const { result } = renderHook(() => useTypingIndicator('ch1', m.socket));
    act(() => { result.current.emitTyping(); });
    act(() => { vi.advanceTimersByTime(2500); result.current.emitTyping(); }); // 3s 전 재입력
    act(() => { vi.advanceTimersByTime(2500); });
    expect(m.stops()).toBe(0); // 아직 idle 아님
    act(() => { vi.advanceTimersByTime(600); });
    expect(m.stops()).toBe(1); // 마지막 입력 후 3s 경과
  });

  it('emitTypingStop은 즉시 stop + idle 타이머 취소', () => {
    const m = createMockSocket();
    const { result } = renderHook(() => useTypingIndicator('ch1', m.socket));
    act(() => { result.current.emitTyping(); result.current.emitTypingStop(); });
    expect(m.stops()).toBe(1);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(m.stops()).toBe(1); // idle-stop 중복 발화 없음
  });
});

describe('useTypingIndicator — 수신 만료', () => {
  it('chat:typing 수신 → 표시, EXPIRY_MS(6s) 후 정확히 제거', () => {
    const m = createMockSocket();
    const { result } = renderHook(() => useTypingIndicator('ch1', m.socket));
    act(() => { m.trigger('chat:typing', { channelId: 'ch1', userId: 'u1', userName: 'Alice' }); });
    expect(result.current.typingText).toBe('Alice님이 입력 중...');
    act(() => { vi.advanceTimersByTime(5000); });
    expect(result.current.typingText).toBe('Alice님이 입력 중...'); // 6s 전 유지
    act(() => { vi.advanceTimersByTime(1100); });
    expect(result.current.typingText).toBeNull(); // 만료 제거
  });

  it('갱신 수신마다 만료 연장', () => {
    const m = createMockSocket();
    const { result } = renderHook(() => useTypingIndicator('ch1', m.socket));
    act(() => { m.trigger('chat:typing', { channelId: 'ch1', userId: 'u1', userName: 'Alice' }); });
    act(() => { vi.advanceTimersByTime(4000); m.trigger('chat:typing', { channelId: 'ch1', userId: 'u1', userName: 'Alice' }); });
    act(() => { vi.advanceTimersByTime(4000); }); // 첫 수신 후 8s지만 갱신으로 연장됨
    expect(result.current.typingText).toBe('Alice님이 입력 중...');
  });

  it('chat:typing:stop 수신 → 즉시 제거', () => {
    const m = createMockSocket();
    const { result } = renderHook(() => useTypingIndicator('ch1', m.socket));
    act(() => { m.trigger('chat:typing', { channelId: 'ch1', userId: 'u1', userName: 'Alice' }); });
    act(() => { m.trigger('chat:typing:stop', { channelId: 'ch1', userId: 'u1' }); });
    expect(result.current.typingText).toBeNull();
  });

  it('해당 보낸이의 메시지 도착 → 입력 중 즉시 제거(전송 후 잔류 방지)', () => {
    const m = createMockSocket();
    const { result } = renderHook(() => useTypingIndicator('ch1', m.socket));
    act(() => { m.trigger('chat:typing', { channelId: 'ch1', userId: 'u1', userName: 'Alice' }); });
    expect(result.current.typingText).toBe('Alice님이 입력 중...');
    act(() => { m.trigger('chat:message:received', { channelId: 'ch1', userId: 'u1' }); });
    expect(result.current.typingText).toBeNull();
  });

  it('재접속 직후 replay typing은 무시', () => {
    const m = createMockSocket();
    const { result } = renderHook(() => useTypingIndicator('ch1', m.socket));
    act(() => { m.trigger('connect'); m.trigger('chat:typing', { channelId: 'ch1', userId: 'u1', userName: 'Alice' }); });
    expect(result.current.typingText).toBeNull(); // 무시 창 내
    act(() => { vi.advanceTimersByTime(1600); m.trigger('chat:typing', { channelId: 'ch1', userId: 'u1', userName: 'Alice' }); });
    expect(result.current.typingText).toBe('Alice님이 입력 중...'); // 창 경과 후 정상
  });
});
