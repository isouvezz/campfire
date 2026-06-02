'use client';

import { useEffect, useRef } from 'react';
import { useCameraStore } from '../store';
import { decideFacePresenceAction, FACE_AWAY_MS } from '../lib/face-presence';

/**
 * 카메라 스토어 facePresent를 presence 상태 변경으로 매핑.
 * - true → 즉시 ONLINE (필요 시)
 * - false → 1분(FACE_AWAY_MS) 지속 시 IDLE
 * - null → 무동작(활동 기반 auto-idle에 위임)
 * DND/invisible은 decideFacePresenceAction에서 차단.
 * @param currentStatus 현재 본인 상태(lowercase)
 * @param onAction 상태 적용 콜백(AppShell이 user-status-change dispatch + PATCH)
 */
export function useFacePresence(currentStatus: string, onAction: (next: 'ONLINE' | 'IDLE') => void): void {
  const facePresent = useCameraStore((s) => s.facePresent);
  const statusRef = useRef(currentStatus);
  statusRef.current = currentStatus;
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;
  const awaySinceRef = useRef<number | null>(null);

  useEffect(() => {
    if (facePresent === null) {
      awaySinceRef.current = null;
      return;
    }
    if (facePresent === true) {
      awaySinceRef.current = null;
      // currentStatus를 deps에 포함(아래) → 얼굴이 잡히는 동안 외부요인(소켓 재접속이 서버의
      // stale IDLE을 self-presence로 적용하는 등)으로 상태가 idle로 밀려도 즉시 ONLINE으로 정정.
      const action = decideFacePresenceAction(true, currentStatus, 0);
      if (action) onActionRef.current(action);
      return;
    }
    // facePresent === false → 미감지 지속 타이머
    if (awaySinceRef.current === null) awaySinceRef.current = Date.now();
    const remaining = Math.max(0, FACE_AWAY_MS - (Date.now() - awaySinceRef.current));
    const timer = setTimeout(() => {
      const elapsed = Date.now() - (awaySinceRef.current ?? Date.now());
      const action = decideFacePresenceAction(false, statusRef.current, elapsed);
      if (action) onActionRef.current(action);
    }, remaining);
    return () => clearTimeout(timer);
  }, [facePresent, currentStatus]);
}
