// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  isChannelMuted, isChannelAll, getChannelLevel, setChannelLevel,
  hydrateMutedChannels, hydrateLevels, _resetMutedForTests,
} from './notification-settings';

describe('notification-settings 3-state', () => {
  beforeEach(() => {
    _resetMutedForTests();
    localStorage.clear();
    vi.restoreAllMocks();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
  });

  it('hydrateLevels: ALL/NONE 권위 초기화, MENTIONS=없음', () => {
    hydrateLevels([{ channelId: 'a', level: 'ALL' }, { channelId: 'b', level: 'NONE' }]);
    expect(getChannelLevel('a')).toBe('ALL');
    expect(isChannelAll('a')).toBe(true);
    expect(getChannelLevel('b')).toBe('NONE');
    expect(isChannelMuted('b')).toBe(true);
    expect(getChannelLevel('c')).toBe('MENTIONS');
  });

  it('hydrateLevels 재호출은 권위적(이전 항목 제거)', () => {
    hydrateLevels([{ channelId: 'a', level: 'ALL' }]);
    hydrateLevels([{ channelId: 'b', level: 'NONE' }]);
    expect(getChannelLevel('a')).toBe('MENTIONS');
    expect(getChannelLevel('b')).toBe('NONE');
  });

  it('setChannelLevel: ALL/NONE set, MENTIONS는 제거 + PUT', () => {
    setChannelLevel('x', 'ALL');
    expect(getChannelLevel('x')).toBe('ALL');
    expect(fetch).toHaveBeenCalledWith('/api/v1/channels/x/notification',
      expect.objectContaining({ method: 'PUT' }));
    setChannelLevel('x', 'MENTIONS');
    expect(getChannelLevel('x')).toBe('MENTIONS');
  });

  it('hydrateMutedChannels 병합: ALL/NONE 반영, MENTIONS 제거, undefined 보존', () => {
    hydrateLevels([{ channelId: 'keep', level: 'ALL' }]);
    hydrateMutedChannels([
      { id: 'a', notifLevel: 'ALL' },
      { id: 'b', notifLevel: 'NONE' },
      { id: 'c', notifLevel: 'MENTIONS' },
      { id: 'd' },
    ]);
    expect(getChannelLevel('a')).toBe('ALL');
    expect(getChannelLevel('b')).toBe('NONE');
    expect(getChannelLevel('c')).toBe('MENTIONS');
    expect(getChannelLevel('d')).toBe('MENTIONS');
    expect(getChannelLevel('keep')).toBe('ALL');
  });

  it('마이그레이션: 기존 localStorage 음소거 → NONE PUT 후 키 제거', () => {
    localStorage.setItem('campfire:muted-channels', JSON.stringify(['old1']));
    hydrateLevels([]);
    expect(fetch).toHaveBeenCalledWith('/api/v1/channels/old1/notification',
      expect.objectContaining({ method: 'PUT' }));
    expect(isChannelMuted('old1')).toBe(true);
    expect(localStorage.getItem('campfire:muted-channels')).toBeNull();
  });
});
