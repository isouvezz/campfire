'use client';

import { safeLocalStorage } from '@/lib/storage';

export type NotifLevel = 'MENTIONS' | 'NONE';

const LEGACY_MUTED_KEY = 'campfire:muted-channels';
const SOUND_KEY = 'campfire:sound-enabled';

// 음소거(NONE) 채널 인메모리 셋 — 서버 채널 목록(notifLevel)에서 hydrate.
const mutedChannels = new Set<string>();
let migrated = false;

function emitChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('campfire:mute-changed'));
}

function putLevel(channelId: string, level: NotifLevel): void {
  // fire-and-forget — 낙관적 갱신이 이미 끝났고, 실패해도 다음 hydrate가 서버 진실로 정정.
  void fetch(`/api/v1/channels/${channelId}/notification`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ level }),
  }).catch(() => {});
}

// 최초 1회 localStorage 음소거를 서버로 이관(legacy 마이그레이션).
function runLegacyMigration(): void {
  if (migrated) return;
  migrated = true;
  const raw = safeLocalStorage.getItem(LEGACY_MUTED_KEY);
  if (!raw) return;
  try {
    const ids = JSON.parse(raw) as string[];
    for (const id of ids) {
      if (!mutedChannels.has(id)) {
        mutedChannels.add(id);
        putLevel(id, 'NONE');
      }
    }
  } catch {
    // 손상된 값 무시
  }
  safeLocalStorage.removeItem(LEGACY_MUTED_KEY);
}

/**
 * 로드 시 사용자의 전체(모든 클래스) 음소거 채널 ID로 권위적 초기화.
 * cross-class 알림(다른 클래스 채널의 데스크톱/소리/스레드 토스트)까지 정확히 게이팅하려면
 * 활성 클래스 채널만으로는 부족하므로, init이 제공하는 전체 목록으로 한 번에 셋을 세운다.
 */
export function hydrateMutedIds(channelIds: string[]): void {
  mutedChannels.clear();
  for (const id of channelIds) mutedChannels.add(id);
  runLegacyMigration();
  emitChanged();
}

/**
 * 클래스별 채널 목록으로 음소거 상태를 **병합**(다른 클래스 항목은 보존).
 * 명시적 레벨만 반영: NONE→추가, MENTIONS→제거. notifLevel 미포함(undefined) 응답은 건드리지 않아
 * cross-class 셋(hydrateMutedIds로 세운)을 덮어쓰지 않는다.
 */
export function hydrateMutedChannels(channels: Array<{ id: string; notifLevel?: NotifLevel }>): void {
  for (const ch of channels) {
    if (ch.notifLevel === 'NONE') mutedChannels.add(ch.id);
    else if (ch.notifLevel === 'MENTIONS') mutedChannels.delete(ch.id);
  }
  emitChanged();
}

/** 채널이 음소거(NONE)인지 — 동기 조회. */
export function isChannelMuted(channelId: string): boolean {
  return mutedChannels.has(channelId);
}

/** 채널의 현재 알림 레벨 — 동기 조회(행 없음/멘션만=MENTIONS, 음소거=NONE). */
export function getChannelLevel(channelId: string): NotifLevel {
  return mutedChannels.has(channelId) ? 'NONE' : 'MENTIONS';
}

/** 채널 알림 레벨 설정 — 낙관적 셋 갱신 + 서버 PUT + 이벤트. 변화 없으면 no-op. */
export function setChannelLevel(channelId: string, level: NotifLevel): void {
  const muted = level === 'NONE';
  if (mutedChannels.has(channelId) === muted) return;
  if (muted) mutedChannels.add(channelId);
  else mutedChannels.delete(channelId);
  putLevel(channelId, level);
  emitChanged();
}

/** 음소거 토글 — setChannelLevel 위임. 새 음소거 상태 반환. */
export function toggleMuteChannel(channelId: string): boolean {
  const next: NotifLevel = mutedChannels.has(channelId) ? 'MENTIONS' : 'NONE';
  setChannelLevel(channelId, next);
  return next === 'NONE';
}

/** 테스트 전용 — 인메모리 상태 초기화. */
export function _resetMutedForTests(): void {
  mutedChannels.clear();
  migrated = false;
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
