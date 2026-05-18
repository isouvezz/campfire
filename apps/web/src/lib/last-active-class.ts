export const COOKIE_NAME = 'lastActiveClassId';
export const COOKIE_MAX_AGE_DAYS = 30;

/** 서버에서 cookie 헤더 raw string을 받아 lastActiveClassId 추출. 없으면 null. */
export function readLastActiveClassIdFromCookie(cookieHeader: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';').map((p) => p.trim());
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const name = part.slice(0, eq);
    if (name === COOKIE_NAME) {
      const raw = part.slice(eq + 1);
      if (raw === '') return null;
      try {
        return decodeURIComponent(raw);
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** 클라이언트에서 document.cookie에 lastActiveClassId 기록. 30일 만료. */
export function writeLastActiveClassIdToCookie(classId: string): void {
  if (typeof document === 'undefined') return;
  const maxAge = COOKIE_MAX_AGE_DAYS * 24 * 60 * 60;
  document.cookie = `${COOKIE_NAME}=${encodeURIComponent(classId)}; Path=/; Max-Age=${maxAge}; SameSite=Lax`;
}
