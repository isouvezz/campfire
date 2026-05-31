'use client';

import { useCallback, useState } from 'react';
import { safeLocalStorage } from '@/lib/storage';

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

  const isRead = useCallback((key: string) => keys.has(key), [keys]);

  const markRead = useCallback((newKeys: string[]) => {
    if (newKeys.length === 0) return;
    setKeys((prev) => {
      const next = new Set(prev);
      for (const k of newKeys) next.add(k);
      const bounded = new Set([...next].slice(-MAX_KEYS));
      save(bounded);
      return bounded;
    });
  }, []);

  return { isRead, markRead };
}
