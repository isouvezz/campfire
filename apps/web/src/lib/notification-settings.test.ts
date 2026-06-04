// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  isChannelMuted, toggleMuteChannel, hydrateMutedChannels, hydrateMutedIds, _resetMutedForTests,
} from './notification-settings';

describe('notification-settings muted set (server-backed)', () => {
  beforeEach(() => {
    _resetMutedForTests();
    localStorage.clear();
    vi.restoreAllMocks();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
  });

  it('hydrateMutedIds: 전체 음소거 ID로 권위적 초기화(clear 후 세팅)', () => {
    hydrateMutedIds(['a', 'b']);
    expect(isChannelMuted('a')).toBe(true);
    expect(isChannelMuted('b')).toBe(true);
    // 재호출 시 이전 항목 제거(권위적)
    hydrateMutedIds(['b']);
    expect(isChannelMuted('a')).toBe(false);
    expect(isChannelMuted('b')).toBe(true);
  });

  it('hydrateMutedChannels: 병합 — NONE 추가/MENTIONS 제거/undefined 보존(다른 클래스 미손상)', () => {
    hydrateMutedIds(['other-class-ch']); // cross-class 음소거(다른 클래스)
    hydrateMutedChannels([
      { id: 'a', notifLevel: 'NONE' },
      { id: 'b', notifLevel: 'MENTIONS' },
      { id: 'c' }, // undefined → 미반영
    ]);
    expect(isChannelMuted('a')).toBe(true);
    expect(isChannelMuted('b')).toBe(false);
    expect(isChannelMuted('c')).toBe(false);
    // 병합이라 다른 클래스 음소거는 보존돼야 함(과거 clear() 버그 회귀 방지)
    expect(isChannelMuted('other-class-ch')).toBe(true);
  });

  it('hydrateMutedChannels: MENTIONS는 기존 음소거를 해제(서버 un-mute 반영)', () => {
    hydrateMutedIds(['a']);
    hydrateMutedChannels([{ id: 'a', notifLevel: 'MENTIONS' }]);
    expect(isChannelMuted('a')).toBe(false);
  });

  it('toggle: 낙관적으로 셋 갱신 + PUT 호출', () => {
    expect(toggleMuteChannel('x')).toBe(true);
    expect(isChannelMuted('x')).toBe(true);
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/channels/x/notification',
      expect.objectContaining({ method: 'PUT' }),
    );
    expect(toggleMuteChannel('x')).toBe(false);
    expect(isChannelMuted('x')).toBe(false);
  });

  it('hydrate가 mute-changed 이벤트를 발생', () => {
    const spy = vi.fn();
    window.addEventListener('campfire:mute-changed', spy);
    hydrateMutedIds(['a']);
    expect(spy).toHaveBeenCalled();
    window.removeEventListener('campfire:mute-changed', spy);
  });

  it('마이그레이션: 기존 localStorage 음소거를 서버로 PUT 후 키 제거(hydrateMutedIds에서 1회)', () => {
    localStorage.setItem('campfire:muted-channels', JSON.stringify(['old1', 'old2']));
    hydrateMutedIds([]);
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/channels/old1/notification',
      expect.objectContaining({ method: 'PUT' }),
    );
    expect(isChannelMuted('old1')).toBe(true);
    expect(localStorage.getItem('campfire:muted-channels')).toBeNull();
  });
});
