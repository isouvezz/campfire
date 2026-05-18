// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { CurrentLocationDto, DwellUpdateEventDto } from '@campfire/shared';
import { useDwellUpdate } from './useDwellUpdate';

function dispatchDwell(detail: DwellUpdateEventDto): void {
  window.dispatchEvent(new CustomEvent('campfire:dwell:update', { detail }));
}

const EMPTY_LOCATION: CurrentLocationDto = {
  type: null,
  targetId: null,
  targetLabel: null,
  startedAt: null,
};

describe('useDwellUpdate', () => {
  it('initial Map은 props로 구성된다', () => {
    const initial = [
      {
        userId: 'u1',
        currentLocation: {
          type: 'CHAT_CHANNEL',
          targetId: 'c1',
          targetLabel: '#일반',
          startedAt: '2026-05-14T00:00:00.000Z',
        } satisfies CurrentLocationDto,
      },
      { userId: 'u2', currentLocation: EMPTY_LOCATION },
    ];
    const { result } = renderHook(() => useDwellUpdate(initial));
    expect(result.current.size).toBe(2);
    expect(result.current.get('u1')?.targetLabel).toBe('#일반');
    expect(result.current.get('u2')?.type).toBeNull();
  });

  it('open 이벤트는 type-based fallback label로 entry를 업데이트한다', () => {
    const { result } = renderHook(() => useDwellUpdate([]));

    act(() => {
      dispatchDwell({
        userId: 'u1',
        classId: 'class1',
        type: 'LOUNGE',
        targetId: 'lounge1',
        action: 'open',
        startedAt: '2026-05-14T01:00:00.000Z',
        endedAt: null,
      });
    });
    expect(result.current.get('u1')).toEqual({
      type: 'LOUNGE',
      targetId: 'lounge1',
      targetLabel: '라운지',
      startedAt: '2026-05-14T01:00:00.000Z',
    });

    act(() => {
      dispatchDwell({
        userId: 'u1',
        classId: 'class1',
        type: 'VOICE_CHANNEL',
        targetId: 'voice7',
        action: 'open',
        startedAt: '2026-05-14T02:00:00.000Z',
        endedAt: null,
      });
    });
    expect(result.current.get('u1')?.targetLabel).toBe('🔊 voice7');
    expect(result.current.get('u1')?.type).toBe('VOICE_CHANNEL');
  });

  it('DM 이벤트는 skip된다 (Phase 4b 정책)', () => {
    const initial = [{ userId: 'u1', currentLocation: EMPTY_LOCATION }];
    const { result } = renderHook(() => useDwellUpdate(initial));
    const before = result.current.get('u1');

    act(() => {
      dispatchDwell({
        userId: 'u1',
        classId: null,
        type: 'DM',
        targetId: 'dm-channel-1',
        action: 'open',
        startedAt: '2026-05-14T01:00:00.000Z',
        endedAt: null,
      });
    });

    expect(result.current.get('u1')).toBe(before);
    expect(result.current.size).toBe(1);
  });

  it('close는 매칭되는 active location을 비운다', () => {
    const initial = [
      {
        userId: 'u1',
        currentLocation: {
          type: 'CHAT_CHANNEL',
          targetId: 'c1',
          targetLabel: '#일반',
          startedAt: '2026-05-14T00:00:00.000Z',
        } satisfies CurrentLocationDto,
      },
    ];
    const { result } = renderHook(() => useDwellUpdate(initial));

    act(() => {
      dispatchDwell({
        userId: 'u1',
        classId: 'class1',
        type: 'CHAT_CHANNEL',
        targetId: 'c1',
        action: 'close',
        startedAt: '2026-05-14T00:00:00.000Z',
        endedAt: '2026-05-14T00:30:00.000Z',
      });
    });
    expect(result.current.get('u1')).toEqual(EMPTY_LOCATION);
  });

  it('close가 다른 target이면 무시된다', () => {
    const initial = [
      {
        userId: 'u1',
        currentLocation: {
          type: 'CHAT_CHANNEL',
          targetId: 'c1',
          targetLabel: '#일반',
          startedAt: '2026-05-14T00:00:00.000Z',
        } satisfies CurrentLocationDto,
      },
    ];
    const { result } = renderHook(() => useDwellUpdate(initial));
    const before = result.current.get('u1');

    act(() => {
      dispatchDwell({
        userId: 'u1',
        classId: 'class1',
        type: 'CHAT_CHANNEL',
        targetId: 'c-other',
        action: 'close',
        startedAt: '2026-05-14T00:00:00.000Z',
        endedAt: '2026-05-14T00:30:00.000Z',
      });
    });
    expect(result.current.get('u1')).toBe(before);
  });

  it('unknown user에 대한 open 이벤트는 Map에 entry를 추가한다', () => {
    const { result } = renderHook(() => useDwellUpdate([]));
    expect(result.current.has('u-new')).toBe(false);

    act(() => {
      dispatchDwell({
        userId: 'u-new',
        classId: 'class1',
        type: 'VIDEO_LECTURE',
        targetId: null,
        action: 'open',
        startedAt: '2026-05-14T03:00:00.000Z',
        endedAt: null,
      });
    });

    expect(result.current.get('u-new')).toEqual({
      type: 'VIDEO_LECTURE',
      targetId: null,
      targetLabel: '강의실',
      startedAt: '2026-05-14T03:00:00.000Z',
    });
  });

  it('unmount 시 window listener가 제거된다', () => {
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const { unmount } = renderHook(() => useDwellUpdate([]));
    unmount();
    const calls = removeSpy.mock.calls.filter(
      ([event]) => event === 'campfire:dwell:update',
    );
    expect(calls.length).toBeGreaterThanOrEqual(1);
    removeSpy.mockRestore();
  });
});
