'use client';

import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { env } from '@/lib/env';

const API_URL =
  typeof window !== 'undefined' && window.location.hostname !== 'localhost'
    ? window.location.origin
    : env.api.publicUrl;

export interface ReadyState { requestId: string; status: 'READY' | 'CAMERA_OFF' | 'FAILED' | 'NO_RESPONSE' }

/** request() 결과 — ok(요청 접수)·offline(서버가 대상 미접속 판정)·error(그 외 실패). */
export type RequestResult =
  | { kind: 'ok'; requestId: string }
  | { kind: 'offline' }
  | { kind: 'error' };

/** 매니저측: 클립 요청 + 결과 수신. 최상위에 1회 마운트. */
export function useMonitorClipRequester(): {
  request: (targetUserId: string, classId: string) => Promise<RequestResult>;
  pending: boolean;
  ready: ReadyState | null;
  clearReady: () => void;
} {
  const socketRef = useRef<Socket | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 현재 대기 중인 요청 id — 스테일/타 요청 결과를 무시하고 타임아웃 매칭에 사용.
  const pendingIdRef = useRef<string | null>(null);
  const [pending, setPending] = useState(false);
  const [ready, setReady] = useState<ReadyState | null>(null);

  function clearTimer(): void {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
  }

  useEffect(() => {
    const s = io(API_URL, {
      auth: (cb: (data: { token: string }) => void) => {
        fetch('/api/socket-token')
          .then((r) => r.ok ? r.json() as Promise<{ token: string }> : Promise.reject())
          .then(({ token }) => cb({ token }))
          .catch(() => cb({ token: '' }));
      },
      reconnection: true,
      reconnectionAttempts: 10,
    });
    socketRef.current = s;
    s.on('monitor:clip-ready', (p: ReadyState) => {
      if (p.requestId !== pendingIdRef.current) return; // 다른 요청/리플레이 결과 무시
      clearTimer();
      pendingIdRef.current = null;
      setReady(p);
      setPending(false);
    });
    return () => { clearTimer(); s.disconnect(); socketRef.current = null; };
  }, []);

  // 온라인이지만 무응답(탭 멈춤·느린 업로드)일 때의 안전망 타임아웃.
  // 오프라인은 요청 전에 presence로 즉시 걸러지므로 이 값까지 기다리지 않는다.
  const REQUEST_TIMEOUT_MS = 15000;

  async function request(targetUserId: string, classId: string): Promise<RequestResult> {
    setPending(true);
    try {
      const r = await fetch('/api/v1/monitor-clips/request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId, classId }),
      });
      if (r.status === 409) { setPending(false); return { kind: 'offline' }; } // 서버 라이브니스 판정 미접속
      if (!r.ok) { setPending(false); return { kind: 'error' }; }
      const { data } = await r.json() as { data: { requestId: string } };
      pendingIdRef.current = data.requestId;
      clearTimer();
      timerRef.current = setTimeout(() => {
        if (pendingIdRef.current !== data.requestId) return;
        pendingIdRef.current = null;
        // 무응답 — 대상이 접속 중으로 보였으나 15초 내 응답 없음(생성 실패와 구분).
        // 목록에 "대기 중"으로 남지 않도록 PENDING 행을 즉시 삭제(best-effort).
        void fetch(`/api/v1/monitor-clips/${data.requestId}`, { method: 'DELETE' }).catch(() => {});
        setReady({ requestId: data.requestId, status: 'NO_RESPONSE' });
        setPending(false);
      }, REQUEST_TIMEOUT_MS);
      return { kind: 'ok', requestId: data.requestId };
    } catch { setPending(false); return { kind: 'error' }; }
  }

  return { request, pending, ready, clearReady: () => setReady(null) };
}
