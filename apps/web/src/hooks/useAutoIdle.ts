'use client';

import { useEffect, useRef } from 'react';

const IDLE_THRESHOLD_MS = 5 * 60 * 1000; // 5분
const THROTTLE_MS = 1000; // 활동 이벤트 throttle

interface UseAutoIdleOptions {
  /** 현재 사용자 status — 'online'/'idle'/'dnd'/'invisible' (lowercase) */
  currentStatus: string;
  /** 5분 무활동 시 호출 (ONLINE → IDLE 전환) */
  onIdle: () => void;
  /** 활동 감지 시 호출 (IDLE → ONLINE 전환). IDLE 상태일 때만 실제 emit해야 함 */
  onActive: () => void;
  /** true면 활동 추적/전환을 정지(얼굴 presence 구동이 우선할 때). */
  paused?: boolean;
}

/**
 * 자동 IDLE 전환 hook.
 * - mouse/keyboard/touch/scroll throttled 1초 + visibilitychange listener
 * - 5분 무활동 시 onIdle
 * - 활동 시 onActive (status가 idle인 경우에만 실제 effect)
 * - DND/INVISIBLE은 사용자 명시 설정 — 자동 전환 차단
 */
export function useAutoIdle({ currentStatus, onIdle, onActive, paused = false }: UseAutoIdleOptions): void {
  const lastActivityAtRef = useRef<number>(Date.now());
  const lastEmitAtRef = useRef<number>(0);
  const statusRef = useRef(currentStatus);
  statusRef.current = currentStatus;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const onIdleRef = useRef(onIdle);
  onIdleRef.current = onIdle;
  const onActiveRef = useRef(onActive);
  onActiveRef.current = onActive;

  useEffect(() => {
    function handleActivity(): void {
      const now = Date.now();
      lastActivityAtRef.current = now;

      if (!pausedRef.current && statusRef.current === 'idle' && now - lastEmitAtRef.current >= THROTTLE_MS) {
        lastEmitAtRef.current = now;
        onActiveRef.current();
      }
    }

    function handleVisibility(): void {
      if (!document.hidden) {
        lastActivityAtRef.current = Date.now();
      }
    }

    const events = ['mousemove', 'keydown', 'touchstart', 'scroll'] as const;
    for (const e of events) window.addEventListener(e, handleActivity, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);

    const interval = setInterval(() => {
      const status = statusRef.current;
      if (pausedRef.current) {
        // 얼굴 presence가 presence를 구동(paused)하는 동안은 "활동 중"으로 간주해 활동시각을 갱신한다.
        // 이렇게 안 하면, 얼굴 감지로 입력 없이 오래 머문 뒤 facePresent가 찰나 null로 깜빡여
        // paused가 풀리는 순간, stale 활동시각 때문에 즉시 자리비움으로 떨어진다(강의 자리비움 깜빡임).
        lastActivityAtRef.current = Date.now();
        return;
      }
      if (status === 'dnd' || status === 'invisible') return;
      if (status === 'idle') return;
      if (Date.now() - lastActivityAtRef.current >= IDLE_THRESHOLD_MS) {
        onIdleRef.current();
      }
    }, 30 * 1000);

    return () => {
      for (const e of events) window.removeEventListener(e, handleActivity);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(interval);
    };
  }, []);
}
