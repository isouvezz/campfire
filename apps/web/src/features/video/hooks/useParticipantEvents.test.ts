// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { ParticipantEvent, RoomEvent, type Participant, type Room } from 'livekit-client';
import { _useParticipantEventsWithRoom } from './useParticipantEvents';

/**
 * MockParticipant — LiveKit Participant 중 on/off만 mock. listener count로 leak 검증.
 */
function createMockParticipant(identity: string): {
  participant: Participant;
  listenerCount: () => number;
  emit: (event: ParticipantEvent) => void;
} {
  const listeners = new Map<ParticipantEvent, Set<() => void>>();
  const participant = {
    identity,
    on(event: ParticipantEvent, fn: () => void) {
      let set = listeners.get(event);
      if (!set) { set = new Set(); listeners.set(event, set); }
      set.add(fn);
      return participant;
    },
    off(event: ParticipantEvent, fn: () => void) {
      listeners.get(event)?.delete(fn);
      return participant;
    },
  } as unknown as Participant;
  return {
    participant,
    listenerCount: () => Array.from(listeners.values()).reduce((acc, s) => acc + s.size, 0),
    emit: (event: ParticipantEvent) => {
      listeners.get(event)?.forEach((fn) => fn());
    },
  };
}

function createMockRoom(local: Participant, remotes: Participant[] = []): {
  room: Room;
  trigger: (event: RoomEvent, ...args: unknown[]) => void;
} {
  const roomListeners = new Map<RoomEvent, Set<(...args: unknown[]) => void>>();
  const remoteMap = new Map<string, Participant>();
  for (const p of remotes) remoteMap.set(p.identity, p);
  const room = {
    localParticipant: local,
    remoteParticipants: remoteMap,
    on(event: RoomEvent, fn: (...args: unknown[]) => void) {
      let set = roomListeners.get(event);
      if (!set) { set = new Set(); roomListeners.set(event, set); }
      set.add(fn);
      return room;
    },
    off(event: RoomEvent, fn: (...args: unknown[]) => void) {
      roomListeners.get(event)?.delete(fn);
      return room;
    },
  } as unknown as Room;
  return {
    room,
    trigger: (event: RoomEvent, ...args: unknown[]) => {
      roomListeners.get(event)?.forEach((fn) => fn(...args));
    },
  };
}

describe('useParticipantEvents (registry pattern)', () => {
  it('초기 마운트 시 local + remote 참가자에 4개 default 이벤트 attach', () => {
    const local = createMockParticipant('user-local');
    const r1 = createMockParticipant('user-1');
    const r2 = createMockParticipant('user-2');
    const { room } = createMockRoom(local.participant, [r1.participant, r2.participant]);

    renderHook(() => _useParticipantEventsWithRoom(room));

    expect(local.listenerCount()).toBe(4);
    expect(r1.listenerCount()).toBe(4);
    expect(r2.listenerCount()).toBe(4);
  });

  it('cleanup 시 모든 listener detach (누수 0)', () => {
    const local = createMockParticipant('user-local');
    const r1 = createMockParticipant('user-1');
    const { room } = createMockRoom(local.participant, [r1.participant]);

    const { unmount } = renderHook(() => _useParticipantEventsWithRoom(room));
    expect(local.listenerCount()).toBe(4);
    expect(r1.listenerCount()).toBe(4);

    unmount();

    expect(local.listenerCount()).toBe(0);
    expect(r1.listenerCount()).toBe(0);
  });

  it('ParticipantConnected 시 신규 participant attach', () => {
    const local = createMockParticipant('user-local');
    const { room, trigger } = createMockRoom(local.participant);
    renderHook(() => _useParticipantEventsWithRoom(room));

    const newP = createMockParticipant('user-new');
    trigger(RoomEvent.ParticipantConnected, newP.participant);

    expect(newP.listenerCount()).toBe(4);
  });

  it('ParticipantDisconnected 시 listener detach', () => {
    const local = createMockParticipant('user-local');
    const r1 = createMockParticipant('user-1');
    const { room, trigger } = createMockRoom(local.participant, [r1.participant]);
    renderHook(() => _useParticipantEventsWithRoom(room));

    expect(r1.listenerCount()).toBe(4);
    trigger(RoomEvent.ParticipantDisconnected, r1.participant);
    expect(r1.listenerCount()).toBe(0);
  });

  it('idempotent: 같은 instance에 attach 중복 호출되어도 listener 1셋만 유지', () => {
    const local = createMockParticipant('user-local');
    const { room, trigger } = createMockRoom(local.participant);
    renderHook(() => _useParticipantEventsWithRoom(room));

    // 같은 participant 인스턴스로 ParticipantConnected 여러 번 발화 (SDK 버그 시뮬레이션)
    const dup = createMockParticipant('user-dup');
    trigger(RoomEvent.ParticipantConnected, dup.participant);
    trigger(RoomEvent.ParticipantConnected, dup.participant);
    trigger(RoomEvent.ParticipantConnected, dup.participant);

    // 4개 이벤트 x 1셋만 유지
    expect(dup.listenerCount()).toBe(4);
  });

  it('동일 identity 다른 instance 등장 시 stale instance detach + 신규 attach', () => {
    const local = createMockParticipant('user-local');
    const oldP = createMockParticipant('user-x');
    const { room, trigger } = createMockRoom(local.participant, [oldP.participant]);
    renderHook(() => _useParticipantEventsWithRoom(room));

    expect(oldP.listenerCount()).toBe(4);

    // 같은 identity로 SDK가 새 instance 생성한 시나리오 (재접속 등)
    const newP = createMockParticipant('user-x');
    trigger(RoomEvent.ParticipantConnected, newP.participant);

    // 이전 instance는 detach, 새 instance는 attach
    expect(oldP.listenerCount()).toBe(0);
    expect(newP.listenerCount()).toBe(4);
  });

  it('events 옵션으로 구독 셋 축소', () => {
    const local = createMockParticipant('user-local');
    const { room } = createMockRoom(local.participant);

    renderHook(() => _useParticipantEventsWithRoom(room, { events: [ParticipantEvent.AttributesChanged] }));

    expect(local.listenerCount()).toBe(1);
  });

  it('participant 이벤트 발화 시 setState 호출로 컴포넌트 re-render 트리거', () => {
    const local = createMockParticipant('user-local');
    const { room } = createMockRoom(local.participant);

    let renderCount = 0;
    const { rerender: _r } = renderHook(() => {
      renderCount += 1;
      _useParticipantEventsWithRoom(room);
    });
    void _r;

    const initial = renderCount;
    local.emit(ParticipantEvent.AttributesChanged);
    // setTick은 비동기 — 약간의 yield 후 확인
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        expect(renderCount).toBeGreaterThan(initial);
        resolve();
      }, 0);
    });
  });

  it('대량 ParticipantConnected/Disconnected 반복 후에도 listener leak 없음', () => {
    const local = createMockParticipant('user-local');
    const { room, trigger } = createMockRoom(local.participant);
    renderHook(() => _useParticipantEventsWithRoom(room));

    const participants = Array.from({ length: 20 }, (_, i) => createMockParticipant(`user-${i}`));

    // 입장 + 퇴장 반복
    for (const p of participants) trigger(RoomEvent.ParticipantConnected, p.participant);
    for (const p of participants) trigger(RoomEvent.ParticipantDisconnected, p.participant);

    for (const p of participants) {
      expect(p.listenerCount()).toBe(0);
    }
  });

  it('cleanup 후 RoomEvent.ParticipantConnected가 발화해도 attach 안 됨', () => {
    const local = createMockParticipant('user-local');
    const { room, trigger } = createMockRoom(local.participant);

    const { unmount } = renderHook(() => _useParticipantEventsWithRoom(room));
    unmount();

    const ghost = createMockParticipant('user-ghost');
    trigger(RoomEvent.ParticipantConnected, ghost.participant);

    expect(ghost.listenerCount()).toBe(0);
  });
});

/**
 * Smoke test: useRoomContext 없이도 hook 자체 import는 동작. (production export 경로 확인용.)
 */
describe('useParticipantEvents (public export)', () => {
  it('module export 정상', async () => {
    const mod = await import('./useParticipantEvents');
    expect(typeof mod.useParticipantEvents).toBe('function');
    expect(typeof mod._useParticipantEventsWithRoom).toBe('function');
  });

  it('room이 null이어도 throw 안 함', () => {
    expect(() => renderHook(() => _useParticipantEventsWithRoom(null))).not.toThrow();
  });
});

// Suppress no-unused-vars for vi (kept for future test extensions)
void vi;
