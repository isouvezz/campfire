// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  isChannelMuted, toggleMuteChannel, hydrateMutedChannels, _resetMutedForTests,
} from './notification-settings';

describe('notification-settings muted set (server-backed)', () => {
  beforeEach(() => {
    _resetMutedForTests();
    localStorage.clear();
    vi.restoreAllMocks();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
  });

  it('hydrate: NONE 채널만 음소거로 적재', () => {
    hydrateMutedChannels([
      { id: 'a', notifLevel: 'NONE' },
      { id: 'b', notifLevel: 'MENTIONS' },
      { id: 'c' },
    ]);
    expect(isChannelMuted('a')).toBe(true);
    expect(isChannelMuted('b')).toBe(false);
    expect(isChannelMuted('c')).toBe(false);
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
    hydrateMutedChannels([{ id: 'a', notifLevel: 'NONE' }]);
    expect(spy).toHaveBeenCalled();
    window.removeEventListener('campfire:mute-changed', spy);
  });

  it('마이그레이션: 기존 localStorage 음소거를 서버로 PUT 후 키 제거', () => {
    localStorage.setItem('campfire:muted-channels', JSON.stringify(['old1', 'old2']));
    hydrateMutedChannels([{ id: 'old1', notifLevel: 'MENTIONS' }]);
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/channels/old1/notification',
      expect.objectContaining({ method: 'PUT' }),
    );
    expect(isChannelMuted('old1')).toBe(true);
    expect(localStorage.getItem('campfire:muted-channels')).toBeNull();
  });
});
