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
// localStorage 차단(시크릿 모드/스토리지 quota 등) 시 module-scope 캐시로 세션 내 일관성 유지.
// 같은 페이지 lifetime 동안엔 같은 deviceId 반환 → token route 'auto' mode 결정 정확.
// 페이지 새로고침 시 새 uuid (다른 device로 인식되지만 회복 가능 — viewer banner의
// "publisher로 전환" 버튼으로 사용자가 명시 takeover 가능).
let memoryDeviceId: string | null = null;

export function getDeviceId(): string {
  if (typeof window === 'undefined') return 'server';
  if (memoryDeviceId) return memoryDeviceId;
  let id = '';
  try {
    id = window.localStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    /* private mode / storage 제한 */
  }
  if (!id) {
    id = generateUuid();
    try {
      window.localStorage.setItem(STORAGE_KEY, id);
    } catch {
      /* 스토리지 쓰기 실패 — memoryDeviceId 캐시로 세션 일관성 유지 */
    }
  }
  memoryDeviceId = id;
  return id;
}

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  // fallback (오래된 브라우저 대응)
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
}
