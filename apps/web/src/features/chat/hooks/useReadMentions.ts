'use client';

import { useCallback, useEffect, useState } from 'react';
import { safeLocalStorage } from '@/lib/storage';

// 같은 탭의 다른 훅 인스턴스(헤더 알림점 ↔ 알림함)가 읽음 상태를 공유하도록 알리는 이벤트.
const READ_MENTIONS_EVENT = 'campfire:read-mentions-changed';

/**
 * 멘션 읽음 상태를 클라이언트(localStorage)에 보관한다.
 *
 * 사용자 멘션(@나)은 Message 기반이라 서버에 읽음 상태가 없고, 그룹 멘션은 서버
 * isRead가 있지만 패널이 즉시 갱신되지 않는다. 두 경우 모두 로컬 dismiss 셋으로
 * "읽음"을 덮어써, 모두읽음·항목클릭 시 인디케이터가 즉시 사라지게 한다.
 * (기기별 — 다른 기기와 동기화되지 않음.)
 */
const STORAGE_KEY = 'campfire:read-mentions';
const MAX_KEYS = 300;

export function mentionKey(m: { kind: 'user' | 'group'; id: string; notificationId?: string }): string {
  return m.kind === 'group' ? `g:${m.notificationId ?? m.id}` : `u:${m.id}`;
}

function load(): Set<string> {
  const raw = safeLocalStorage.getItem(STORAGE_KEY);
  if (!raw) return new Set();
  try {
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr) ? new Set(arr.filter((k): k is string => typeof k === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function save(keys: Set<string>): void {
  // 최근 MAX_KEYS개만 보관 (Set은 삽입 순서 유지 → 뒤쪽이 최신).
  const bounded = [...keys].slice(-MAX_KEYS);
  safeLocalStorage.setItem(STORAGE_KEY, JSON.stringify(bounded));
}

export function useReadMentions() {
  const [keys, setKeys] = useState<Set<string>>(load);

  // 다른 인스턴스가 읽음 처리하면 localStorage에서 재로드 — 헤더 알림점과 알림함이 동기화된다.
  useEffect(() => {
    const onChanged = () => setKeys(load());
    window.addEventListener(READ_MENTIONS_EVENT, onChanged);
    return () => window.removeEventListener(READ_MENTIONS_EVENT, onChanged);
  }, []);

  const isRead = useCallback((key: string) => keys.has(key), [keys]);

  const markRead = useCallback((newKeys: string[]) => {
    if (newKeys.length === 0) return;
    // 최신 localStorage 기준으로 병합·저장을 **동기적으로** 먼저 한 뒤 전파한다.
    // (save를 setState updater 안에 두면 dispatch가 save보다 먼저 실행돼 리스너가 stale을 읽음.)
    const merged = load();
    for (const k of newKeys) merged.add(k);
    const bounded = new Set([...merged].slice(-MAX_KEYS));
    save(bounded);
    setKeys(bounded);
    // 같은 탭의 다른 훅 인스턴스에 전파 — 이 시점엔 localStorage가 이미 갱신됨.
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(READ_MENTIONS_EVENT));
  }, []);

  return { isRead, markRead };
}
