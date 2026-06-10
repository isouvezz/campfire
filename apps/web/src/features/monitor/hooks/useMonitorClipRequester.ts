'use client';

import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { env } from '@/lib/env';

const API_URL =
  typeof window !== 'undefined' && window.location.hostname !== 'localhost'
    ? window.location.origin
    : env.api.publicUrl;

export interface ReadyState { requestId: string; status: 'READY' | 'CAMERA_OFF' | 'FAILED' }

/** 매니저측: 클립 요청 + 결과 수신. 최상위에 1회 마운트. */
export function useMonitorClipRequester(): {
  request: (targetUserId: string, classId: string) => Promise<string | null>;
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

  // 대상이 오프라인이거나 응답이 없으면 무한 "요청 중"으로 고착되지 않도록 타임아웃.
  const REQUEST_TIMEOUT_MS = 25000;

  async function request(targetUserId: string, classId: string): Promise<string | null> {
    setPending(true);
    try {
      const r = await fetch('/api/v1/monitor-clips/request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId, classId }),
      });
      if (!r.ok) { setPending(false); return null; }
      const { data } = await r.json() as { data: { requestId: string } };
      pendingIdRef.current = data.requestId;
      clearTimer();
      timerRef.current = setTimeout(() => {
        if (pendingIdRef.current !== data.requestId) return;
        pendingIdRef.current = null;
        setReady({ requestId: data.requestId, status: 'FAILED' });
        setPending(false);
      }, REQUEST_TIMEOUT_MS);
      return data.requestId;
    } catch { setPending(false); return null; }
  }

  return { request, pending, ready, clearReady: () => setReady(null) };
}
