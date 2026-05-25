'use client';

import { safeLocalStorage } from '@/lib/storage';

const MUTED_KEY = 'campfire:muted-channels';
const SOUND_KEY = 'campfire:sound-enabled';

/** 음소거된 채널 ID 목록 조회 */
export function getMutedChannels(): Set<string> {
  const raw = safeLocalStorage.getItem(MUTED_KEY);
  return raw ? new Set(JSON.parse(raw) as string[]) : new Set();
}

/** 채널 음소거 토글 */
export function toggleMuteChannel(channelId: string): boolean {
  const muted = getMutedChannels();
  const isMuted = muted.has(channelId);
  if (isMuted) {
    muted.delete(channelId);
  } else {
    muted.add(channelId);
  }
  safeLocalStorage.setItem(MUTED_KEY, JSON.stringify([...muted]));
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('campfire:mute-changed'));
  return !isMuted; // 새 음소거 상태 반환
}

/** 채널이 음소거인지 확인 */
export function isChannelMuted(channelId: string): boolean {
  return getMutedChannels().has(channelId);
}

/** 전역 알림 소리 활성화 여부 */
export function isSoundEnabled(): boolean {
  return safeLocalStorage.getItem(SOUND_KEY) !== 'false';
}

/** 전역 알림 소리 토글 */
export function toggleSound(): boolean {
  const enabled = !isSoundEnabled();
  safeLocalStorage.setItem(SOUND_KEY, String(enabled));
  return enabled;
}
