'use client';

import { useEffect, useState } from 'react';

/**
 * `disconnected`가 `delayMs` 이상 "연속으로" 참일 때만 true를 반환한다.
 *
 * 소켓은 매 페이지 로드/이동마다 새로 연결되며, 연결 핸드셰이크(토큰 발급 + websocket)
 * 동안 잠깐 미연결 상태가 된다. 이 구간까지 끊김 배너를 띄우면 새로고침마다 빨간 배너가
 * 깜빡여 사용자가 불안해한다. 짧은 재연결 블립도 마찬가지.
 *
 * → 미연결이 delay 이상 지속될 때만 배너를 띄우고, 재연결되면 즉시 숨긴다.
 * (연결 "중"과 연결 "끊김"을 구분 — 진짜 지속 장애는 그대로 노출된다.)
 */
export function useSustainedDisconnect(disconnected: boolean, delayMs = 2500): boolean {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!disconnected) {
      setShow(false);
      return;
    }
    const timer = setTimeout(() => setShow(true), delayMs);
    return () => clearTimeout(timer);
  }, [disconnected, delayMs]);

  return show;
}
