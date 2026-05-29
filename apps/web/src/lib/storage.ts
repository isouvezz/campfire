/**
 * 브라우저 스토리지 안전 래퍼.
 *
 * localStorage / sessionStorage 직접 접근 금지 (CONVENTIONS 7.3).
 * 이 모듈을 경유하면 SSR 환경과 시크릿 모드(스토리지 차단) 모두 처리됨.
 */

function guard(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function sessionGuard(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export const safeLocalStorage = {
  getItem(key: string): string | null {
    try {
      return guard()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): void {
    try {
      guard()?.setItem(key, value);
    } catch {
      // quota 초과 또는 스토리지 차단 — 조용히 무시
    }
  },
  removeItem(key: string): void {
    try {
      guard()?.removeItem(key);
    } catch {
      // 조용히 무시
    }
  },
};

export const safeSessionStorage = {
  getItem(key: string): string | null {
    try {
      return sessionGuard()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): void {
    try {
      sessionGuard()?.setItem(key, value);
    } catch {
      // quota 초과 또는 스토리지 차단 — 조용히 무시
    }
  },
  removeItem(key: string): void {
    try {
      sessionGuard()?.removeItem(key);
    } catch {
      // 조용히 무시
    }
  },
};
