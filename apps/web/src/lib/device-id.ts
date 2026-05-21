/**
 * 브라우저 영구 device 식별자(uuid). localStorage 'campfire:deviceId'에 1회 생성/저장.
 *
 * 강의 멀티 디바이스 자동 모드 결정에 사용 — 본인의 publisher reconnect와 다른 device
 * 진입을 구분. 같은 deviceId = 자기 자신 reconnect(publisher 유지), 다른 deviceId =
 * 다른 device(viewer 발급).
 *
 * 시크릿 모드/스토리지 초기화 시 신규 deviceId 생성 — 그 시점부터 다른 device로 인식.
 * SSR-safe: typeof window 체크.
 */

const STORAGE_KEY = 'campfire:deviceId';

export function getDeviceId(): string {
  if (typeof window === 'undefined') return 'server';
  let id = '';
  try {
    id = window.localStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    /* private mode / storage 제한 — 메모리 fallback */
  }
  if (!id) {
    id = generateUuid();
    try {
      window.localStorage.setItem(STORAGE_KEY, id);
    } catch {
      /* 스토리지 쓰기 실패 — 세션 내 새 uuid 반환, 다음 호출 시 또 새로 생성 */
    }
  }
  return id;
}

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  // fallback (오래된 브라우저 대응)
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
}
