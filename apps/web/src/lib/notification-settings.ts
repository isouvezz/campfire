'use client';

import { safeLocalStorage } from '@/lib/storage';

export type NotifLevel = 'ALL' | 'MENTIONS' | 'NONE';

const LEGACY_MUTED_KEY = 'campfire:muted-channels';
const SOUND_KEY = 'campfire:sound-enabled';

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

// 채널 알림 레벨(비-기본만 저장). 키 없음 = MENTIONS.
const channelLevels = new Map<string, 'ALL' | 'NONE'>();
let migrated = false;

function runLegacyMigration(): void {
  if (migrated) return;
  migrated = true;
  const raw = safeLocalStorage.getItem(LEGACY_MUTED_KEY);
  if (!raw) return;
  try {
    const ids = JSON.parse(raw) as string[];
    for (const id of ids) {
      if (channelLevels.get(id) !== 'NONE') { channelLevels.set(id, 'NONE'); putLevel(id, 'NONE'); }
    }
  } catch { /* 손상 무시 */ }
  safeLocalStorage.removeItem(LEGACY_MUTED_KEY);
}

/** 로드 시 전체(모든 클래스) 비-기본 레벨로 권위적 초기화. */
export function hydrateLevels(entries: Array<{ channelId: string; level: NotifLevel }>): void {
  channelLevels.clear();
  for (const e of entries) {
    if (e.level === 'ALL' || e.level === 'NONE') channelLevels.set(e.channelId, e.level);
  }
  runLegacyMigration();
  emitChanged();
}

/** 클래스별 채널 목록으로 레벨 병합(다른 클래스 항목 보존). */
export function hydrateMutedChannels(channels: Array<{ id: string; notifLevel?: NotifLevel }>): void {
  for (const ch of channels) {
    if (ch.notifLevel === 'ALL' || ch.notifLevel === 'NONE') channelLevels.set(ch.id, ch.notifLevel);
    else if (ch.notifLevel === 'MENTIONS') channelLevels.delete(ch.id);
  }
  emitChanged();
}

export function getChannelLevel(channelId: string): NotifLevel {
  return channelLevels.get(channelId) ?? 'MENTIONS';
}
export function isChannelMuted(channelId: string): boolean {
  return channelLevels.get(channelId) === 'NONE';
}
export function isChannelAll(channelId: string): boolean {
  return channelLevels.get(channelId) === 'ALL';
}

/** 레벨 설정 — 낙관적 + PUT + 이벤트. 변화 없으면 no-op. */
export function setChannelLevel(channelId: string, level: NotifLevel): void {
  if (getChannelLevel(channelId) === level) return;
  if (level === 'MENTIONS') channelLevels.delete(channelId);
  else channelLevels.set(channelId, level);
  putLevel(channelId, level);
  emitChanged();
}

/** 음소거 토글 — setChannelLevel 위임(NONE↔MENTIONS). */
export function toggleMuteChannel(channelId: string): boolean {
  const next: NotifLevel = isChannelMuted(channelId) ? 'MENTIONS' : 'NONE';
  setChannelLevel(channelId, next);
  return next === 'NONE';
}

export function _resetMutedForTests(): void {
  channelLevels.clear();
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
