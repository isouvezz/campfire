'use client';

import { useEffect, useState } from 'react';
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

// ── 탭당 단일 공유 소켓 (ref-count) ──────────────────────────────────────────
// useSocket()을 여러 컴포넌트(AppShell·VideoRoom·ClassActivityTab 등)가 호출하면 호출마다
// 별도 연결이 생긴다. presence는 연결마다 device 슬롯이라, 한 연결만 IDLE이고 나머지가 ONLINE이면
// online-wins로 자리비움이 가려진다(카메라 자리비움인데 남들에겐 online 고착). 또한 카메라 캡쳐·모니터
// 클립 훅도 이 공유 소켓을 쓰게 해 "한 탭 = 한 연결"을 보장한다.
let sharedSocket: Socket | null = null;
let refCount = 0;
let sharedConnected = false;
const subscribers = new Set<() => void>();
const joinedChannels = new Set<string>();
let pendingJoins: string[] = [];
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

function notify(): void {
  for (const fn of subscribers) fn();
}

// 채널 목록 로드 시 룸 join (소켓 미연결이면 대기 후 connect 때 일괄 join).
function handleJoinChannels(e: Event): void {
  const channelIds = (e as CustomEvent).detail as string[];
  const newIds = channelIds.filter((id) => !joinedChannels.has(id));
  if (newIds.length === 0) return;
  if (sharedSocket?.connected) {
    sharedSocket.emit('chat:channels:join-batch', newIds);
    for (const id of newIds) joinedChannels.add(id);
  } else {
    for (const id of newIds) if (!pendingJoins.includes(id)) pendingJoins.push(id);
  }
}

function handleDwell(payload: DwellUpdateEventDto): void {
  window.dispatchEvent(new CustomEvent('campfire:dwell:update', { detail: payload }));
}

function createSharedSocket(): void {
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
    // websocket 우선 — polling 위주 연결이 잦은 transport close·재연결로 메시지를 놓치는 문제.
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: 10,
    reconnectionDelay: 1000,
  });

  s.on('connect', () => {
    sharedConnected = true;
    // reconnect 시 이전에 join했던 채널 + 대기 채널 재가입(중복 제거 — server는 멱등).
    const allIds = [...new Set([...joinedChannels, ...pendingJoins])];
    if (allIds.length > 0) {
      s.emit('chat:channels:join-batch', allIds);
      for (const id of pendingJoins) joinedChannels.add(id);
      pendingJoins = [];
    }
    s.emit('presence:heartbeat'); // 연결 직후 즉시 1회
    notify();
  });

  s.on('disconnect', (reason) => {
    sharedConnected = false;
    // io client disconnect: 정상 종료 (페이지 unmount 등) — drop
    if (reason !== 'io client disconnect') {
      clientLog.warn('socket', 'socket disconnected', { reason: String(reason) });
    }
    notify();
  });

  s.on('dwell:update', handleDwell);
  window.addEventListener('socket-join-channels', handleJoinChannels);
  // Phase 4a: presence heartbeat 60s emit (서버 sweep timeout 90s).
  heartbeatTimer = setInterval(() => {
    if (s.connected) s.emit('presence:heartbeat');
  }, 60_000);

  sharedSocket = s;
}

function teardownSharedSocket(): void {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  window.removeEventListener('socket-join-channels', handleJoinChannels);
  if (sharedSocket) {
    sharedSocket.disconnect();
    sharedSocket = null;
  }
  sharedConnected = false;
  joinedChannels.clear();
  pendingJoins = [];
}

export function useSocket(): UseSocketResult {
  const [, force] = useState(0);

  useEffect(() => {
    refCount += 1;
    if (!sharedSocket) createSharedSocket();
    const rerender = () => force((n) => n + 1);
    subscribers.add(rerender);
    rerender(); // 마운트 시 현재 socket/connected 반영

    return () => {
      refCount -= 1;
      subscribers.delete(rerender);
      if (refCount === 0) teardownSharedSocket();
    };
  }, []);

  return { socket: sharedSocket, isConnected: sharedConnected };
}
