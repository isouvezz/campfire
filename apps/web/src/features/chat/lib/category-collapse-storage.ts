import { safeLocalStorage } from '@/lib/storage';

const KEY_PREFIX = 'chat-sidebar-collapsed-categories';

export function getCollapsedCategories(classId: string): Set<string> {
  const raw = safeLocalStorage.getItem(`${KEY_PREFIX}:${classId}`);
  if (!raw) return new Set();
  try {
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return new Set();
    return new Set(arr.filter((x): x is string => typeof x === 'string'));
  } catch {
    return new Set();
  }
}

export function setCollapsedCategories(classId: string, ids: Set<string>): void {
  safeLocalStorage.setItem(`${KEY_PREFIX}:${classId}`, JSON.stringify([...ids]));
}
