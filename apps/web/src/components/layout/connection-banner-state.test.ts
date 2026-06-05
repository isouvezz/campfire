import { describe, it, expect } from 'vitest';
import { connectionBannerState } from './connection-banner-state';

describe('connectionBannerState', () => {
  it('연결됨이면 항상 none', () => {
    expect(connectionBannerState({ isConnected: true, justResumed: true, sustainedDisconnect: true })).toBe('none');
  });

  it('재개 직후 미연결 → loading (빨간 배너 대신)', () => {
    expect(connectionBannerState({ isConnected: false, justResumed: true, sustainedDisconnect: false })).toBe('loading');
  });

  it('재개 직후엔 지속 미연결이어도 loading 우선', () => {
    expect(connectionBannerState({ isConnected: false, justResumed: true, sustainedDisconnect: true })).toBe('loading');
  });

  it('재개 grace 밖 + 지속 미연결 → disconnected(진짜 장애)', () => {
    expect(connectionBannerState({ isConnected: false, justResumed: false, sustainedDisconnect: true })).toBe('disconnected');
  });

  it('재개 아님 + 짧은 블립(미지속) → none (배너 숨김)', () => {
    expect(connectionBannerState({ isConnected: false, justResumed: false, sustainedDisconnect: false })).toBe('none');
  });
});
