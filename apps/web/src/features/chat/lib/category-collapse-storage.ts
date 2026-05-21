const KEY_PREFIX = 'chat-sidebar-collapsed-categories';

export function getCollapsedCategories(classId: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(`${KEY_PREFIX}:${classId}`);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return new Set();
    return new Set(arr.filter((x): x is string => typeof x === 'string'));
  } catch {
    return new Set();
  }
}

export function setCollapsedCategories(classId: string, ids: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${KEY_PREFIX}:${classId}`, JSON.stringify([...ids]));
  } catch {
    // localStorage full or disabled — silent
  }
}
