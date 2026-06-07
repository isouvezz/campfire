/**
 * 강의 자동 재접속 마커.
 *
 * 배포/새로고침으로 페이지가 리로드되면 메모리 state(useLiveKit connection)가 사라져
 * 강의 연결이 끊긴다. "직전에 강의에 있었다"는 신호를 탭별 sessionStorage에 남겨,
 * 리로드 후 AppShell이 이를 읽고 강의에 자동 재입장한다.
 *
 * - sessionStorage(safeSessionStorage 래퍼): 새로고침엔 생존, 탭 닫으면 소멸 →
 *   멀티탭 중복입장·탭닫힘 방치를 자연히 회피.
 * - TTL: 좀비 마커 차단(배포/리로드 윈도우보다 충분히 긴 5분).
 * - cameraEnabled: 카메라 OFF 상태 보존(프라이버시) — 불명확하면 OFF로 폴백.
 */
import { safeSessionStorage } from '@/lib/storage';

export interface RejoinMarker {
  classId: string;
  cameraEnabled: boolean;
  ts: number;
}

const KEY = 'campfire:lecture-rejoin:v1';
const TTL_MS = 5 * 60_000;

export function saveRejoinMarker(classId: string, cameraEnabled: boolean, now: number = Date.now()): void {
  if (!classId) return;
  const marker: RejoinMarker = { classId, cameraEnabled, ts: now };
  safeSessionStorage.setItem(KEY, JSON.stringify(marker));
}

export function clearRejoinMarker(): void {
  safeSessionStorage.removeItem(KEY);
}

export function readRejoinMarker(now: number = Date.now()): RejoinMarker | null {
  const raw = safeSessionStorage.getItem(KEY);
  if (!raw) return null;
  let parsed: Partial<RejoinMarker> | null;
  try {
    parsed = JSON.parse(raw) as Partial<RejoinMarker>;
  } catch {
    clearRejoinMarker();
    return null;
  }
  if (!parsed || typeof parsed.classId !== 'string' || !parsed.classId || typeof parsed.ts !== 'number') {
    clearRejoinMarker();
    return null;
  }
  if (now - parsed.ts > TTL_MS) {
    clearRejoinMarker();
    return null;
  }
  // cameraEnabled는 명시적 true일 때만 true (불명확하면 프라이버시 우선 OFF)
  return { classId: parsed.classId, cameraEnabled: parsed.cameraEnabled === true, ts: parsed.ts };
}

/** LiveKit roomName(`class-<classId>`)에서 classId 추출. 형식 불일치면 null. */
export function classIdFromRoomName(roomName: string | null | undefined): string | null {
  if (!roomName) return null;
  const prefix = 'class-';
  return roomName.startsWith(prefix) ? roomName.slice(prefix.length) : null;
}
