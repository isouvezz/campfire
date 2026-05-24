'use client';

import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { DwellUpdateEventDto } from '@campfire/shared';
import { env } from '@/lib/env';
import { clientLog } from '@/lib/client-logger';

interface UseSocketResult {
  socket: Socket | null;
  isConnected: boolean;
}

// 프로덕션: 같은 origin 사용 (nginx가 /socket.io/ → API 서버로 프록시)
// 개발: localhost:3001 직접 연결
const API_URL =
  typeof window !== 'undefined' && window.location.hostname !== 'localhost'
    ? window.location.origin
    : env.api.publicUrl;

export function useSocket(): UseSocketResult {
  const [isConnected, setIsConnected] = useState(false);
  const [socket, setSocket] = useState<Socket | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const joinedChannelsRef = useRef<Set<string>>(new Set());
  const pendingJoinRef = useRef<string[]>([]); // 소켓 연결 전 대기 중인 채널

  useEffect(() => {
    let cancelled = false;

    if (socketRef.current?.connected) {
      setSocket(socketRef.current);
      setIsConnected(true);
      return;
    }

    const s = io(API_URL, {
      // auth 콜백 형식: 초기 연결 및 매 재연결마다 호출되어 fresh 토큰을 발급받음.
      // 정적 객체 형식(`auth: { token }`)은 마운트 시 한 번만 토큰을 가져오므로
      // 재연결 시 만료된 토큰이 재사용되는 문제가 있음 (R-16).
      auth: (cb: (data: { token: string }) => void) => {
        fetch('/api/socket-token')
          .then((r) => {
            if (!r.ok) throw new Error('Not authenticated');
            return r.json() as Promise<{ token: string }>;
          })
          .then((json) => cb({ token: json.token }))
          .catch(() => cb({ token: '' }));
      },
      // websocket 우선 — polling 위주 연결이 잦은 transport close·재연결로 메시지를
      // 놓치는 문제. nginx가 /socket.io websocket proxy를 지원하므로 websocket 직결.
      // 실패 시 polling fallback (배열 순서).
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
    });

    s.on('connect', () => {
      if (cancelled) return;
      setIsConnected(true);
      // reconnect 시 이전에 join했던 채널 재가입.
      // pendingJoinRef와 joinedChannelsRef가 겹칠 수 있어 Set으로 중복 제거 — server는
      // 멱등 처리하나 불필요한 enrollment 조회 회피.
      const allIds = [...new Set([...joinedChannelsRef.current, ...pendingJoinRef.current])];
      if (allIds.length > 0) {
        s.emit('chat:channels:join-batch', allIds);
        for (const id of pendingJoinRef.current) joinedChannelsRef.current.add(id);
        pendingJoinRef.current = [];
      }
    });

    s.on('disconnect', (reason) => {
      if (!cancelled) setIsConnected(false);
      // io client disconnect: 정상 종료 (페이지 unmount 등) — drop
      if (reason !== 'io client disconnect') {
        clientLog.warn('socket', 'socket disconnected', { reason: String(reason) });
      }
    });

    socketRef.current = s;
    if (!cancelled) setSocket(s);

    return () => {
      cancelled = true;
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
        setSocket(null);
        setIsConnected(false);
      }
    };
  }, []);

  // 외부에서 호출: 채널 목록이 로드되면 소켓 룸 join
  useEffect(() => {
    function handleJoinChannels(e: Event) {
      const channelIds = (e as CustomEvent).detail as string[];
      const newIds = channelIds.filter((id) => !joinedChannelsRef.current.has(id));
      if (newIds.length === 0) return;

      const s = socketRef.current;
      if (s?.connected) {
        // 소켓 연결됨 → 즉시 join
        s.emit('chat:channels:join-batch', newIds);
        for (const id of newIds) joinedChannelsRef.current.add(id);
      } else {
        // 소켓 미연결 → 대기열에 저장 (연결 시 자동 join, 중복 제거)
        for (const id of newIds) {
          if (!pendingJoinRef.current.includes(id)) pendingJoinRef.current.push(id);
        }
      }
    }

    window.addEventListener('socket-join-channels', handleJoinChannels);
    return () => window.removeEventListener('socket-join-channels', handleJoinChannels);
  }, []); // socket 의존 제거 — socketRef로 항상 최신 참조

  // Phase 4a: presence heartbeat 60s emit.
  // 서버 sweep timeout = 90s. 60s 주기 = 1회 loss 허용 + 30s 보호 margin.
  // 모바일 배터리 영향: 작은 emit 1회/분 수준으로 무시할 수준.
  useEffect(() => {
    if (!socket || !isConnected) return;
    socket.emit('presence:heartbeat'); // 연결 직후 즉시 1회
    const id = setInterval(() => socket.emit('presence:heartbeat'), 60_000);
    return () => clearInterval(id);
  }, [socket, isConnected]);

  // Phase 4a: dwell:update broadcast → window CustomEvent 디스패치.
  // UI wire (membership panel 등)는 Phase 4b에서 진행, 본 PR은 이벤트 발생만 보장.
  useEffect(() => {
    if (!socket) return;
    function handler(payload: DwellUpdateEventDto) {
      window.dispatchEvent(new CustomEvent('campfire:dwell:update', { detail: payload }));
    }
    socket.on('dwell:update', handler);
    return () => {
      socket.off('dwell:update', handler);
    };
  }, [socket]);

  return { socket, isConnected };
}
