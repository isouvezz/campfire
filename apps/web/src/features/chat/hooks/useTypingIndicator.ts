'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';

// 타이핑 인디케이터 타이밍 — 불변식: 갱신 < idle-stop ≤ 만료 < 서버 백스톱(10s, chat-handler).
// - REFRESH_MS: 연속 입력 중 start 재발신 주기(쓰로틀). 짧을수록 갱신 잦음.
// - IDLE_STOP_MS: 마지막 입력 후 이만큼 무입력이면 stop을 명시 발신(결정적 제거 — 만료 대기 안 함).
// - EXPIRY_MS: 수신측 자동 만료. stop 패킷 유실 시 폴백. 갱신주기보다 넉넉해야 갱신 지연 플리커 방지.
// - RECONNECT_IGNORE_MS: 재접속 직후 replay 잔여 typing 무시 창.
const REFRESH_MS = 2000;
const IDLE_STOP_MS = 3000;
const EXPIRY_MS = 6000;
const RECONNECT_IGNORE_MS = 1500;

interface TypingUser {
  userId: string;
  userName: string;
}

export function useTypingIndicator(channelId: string | null, socket: Socket | null) {
  const [typingUsers, setTypingUsers] = useState<TypingUser[]>([]);
  const lastEmitRef = useRef(0);
  // 발신측 idle-stop 타이머 — 마지막 입력 후 IDLE_STOP_MS 무입력 시 stop 발신.
  const idleStopRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 수신측 사용자별 만료 타이머 — 1초 폴링 대신 정확한 시점에 1회 제거(±jitter 제거).
  const expiryTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  // (재)접속 직후 이 시각까지 도착하는 typing은 무시 — connectionStateRecovery가
  // 재생하는 오래된 typing이 "입장만 해도 입력중"으로 보이는 것 방지(서버 volatile 보강).
  const ignoreUntilRef = useRef(0);

  // 수신: 다른 사용자가 타이핑 중
  useEffect(() => {
    if (!socket) return;
    const expiryTimers = expiryTimersRef.current;

    function clearExpiry(userId: string): void {
      const t = expiryTimers.get(userId);
      if (t) { clearTimeout(t); expiryTimers.delete(userId); }
    }
    function clearAllExpiry(): void {
      for (const t of expiryTimers.values()) clearTimeout(t);
      expiryTimers.clear();
    }

    function handleTyping(payload: { channelId: string; userId: string; userName: string }) {
      if (payload.channelId !== channelId) return;
      if (Date.now() < ignoreUntilRef.current) return; // 재접속 직후 replay 잔여 무시

      // 사용자별 만료 타이머 (재)무장 — 갱신이 올 때마다 EXPIRY_MS 연장.
      clearExpiry(payload.userId);
      expiryTimers.set(payload.userId, setTimeout(() => {
        expiryTimers.delete(payload.userId);
        setTypingUsers((prev) => prev.filter((u) => u.userId !== payload.userId));
      }, EXPIRY_MS));

      setTypingUsers((prev) => {
        const filtered = prev.filter((u) => u.userId !== payload.userId);
        return [...filtered, { userId: payload.userId, userName: payload.userName }];
      });
    }

    function handleTypingStop(payload: { channelId: string; userId: string }) {
      if (payload.channelId !== channelId) return;
      clearExpiry(payload.userId);
      setTypingUsers((prev) => prev.filter((u) => u.userId !== payload.userId));
    }

    // 메시지가 도착하면 그 보낸이의 입력 중 표시를 즉시 제거 — 전송=타이핑 종료(슬랙/디스코드 동일).
    // 명시적 stop이 유실돼도 메시지 도착만으로 인디케이터가 바로 사라져 "전송 후 잔류"를 막는다.
    function handleMessage(payload: { channelId: string; userId: string }) {
      if (payload.channelId !== channelId || !payload.userId) return;
      clearExpiry(payload.userId);
      setTypingUsers((prev) => prev.filter((u) => u.userId !== payload.userId));
    }

    // (재)접속 시 쌓여 있던 typing 표시를 비우고, 직후 replay분을 잠시 무시.
    function handleConnect() {
      ignoreUntilRef.current = Date.now() + RECONNECT_IGNORE_MS;
      clearAllExpiry();
      setTypingUsers([]);
    }

    socket.on('chat:typing', handleTyping);
    socket.on('chat:typing:stop', handleTypingStop);
    socket.on('chat:message:received', handleMessage);
    socket.on('connect', handleConnect);
    return () => {
      socket.off('chat:typing', handleTyping);
      socket.off('chat:typing:stop', handleTypingStop);
      socket.off('chat:message:received', handleMessage);
      socket.off('connect', handleConnect);
      clearAllExpiry();
    };
  }, [socket, channelId]);

  // 채널 변경 시 초기화 (만료 타이머도 정리)
  useEffect(() => {
    setTypingUsers([]);
    const expiryTimers = expiryTimersRef.current;
    for (const t of expiryTimers.values()) clearTimeout(t);
    expiryTimers.clear();
  }, [channelId]);

  // 발신: 타이핑 종료 알림 (blur / 전송 / idle-stop / 언마운트 시). ref로 emitTyping에서 순환참조 없이 호출.
  const emitTypingStop = useCallback(() => {
    if (idleStopRef.current) { clearTimeout(idleStopRef.current); idleStopRef.current = null; }
    lastEmitRef.current = 0; // 쓰로틀 리셋 — 다음 입력 시 즉시 재발신 가능
    if (!socket?.connected || !channelId) return;
    socket.emit('chat:typing:stop', channelId);
  }, [socket, channelId]);
  const emitTypingStopRef = useRef(emitTypingStop);
  emitTypingStopRef.current = emitTypingStop;

  // 발신: 내가 타이핑 중임을 알림. start는 REFRESH_MS 쓰로틀, idle-stop 타이머는 매 입력마다 재무장.
  const emitTyping = useCallback(() => {
    if (!socket?.connected || !channelId) return;
    // idle-stop 재무장 — 입력이 멈추면 IDLE_STOP_MS 후 stop 발신(결정적 제거).
    if (idleStopRef.current) clearTimeout(idleStopRef.current);
    idleStopRef.current = setTimeout(() => { emitTypingStopRef.current(); }, IDLE_STOP_MS);
    // start emit은 쓰로틀 — 연속 입력 중 과다 발신/증폭 방지.
    const now = Date.now();
    if (now - lastEmitRef.current < REFRESH_MS) return;
    lastEmitRef.current = now;
    socket.emit('chat:typing:start', channelId);
  }, [socket, channelId]);

  // 언마운트 시 idle-stop 타이머 정리
  useEffect(() => () => {
    if (idleStopRef.current) clearTimeout(idleStopRef.current);
  }, []);

  const typingText = formatTypingText(typingUsers);

  return { typingText, emitTyping, emitTypingStop };
}

function formatTypingText(users: TypingUser[]): string | null {
  if (users.length === 0) return null;
  if (users.length === 1) return `${users[0]!.userName}님이 입력 중...`;
  if (users.length === 2) return `${users[0]!.userName}, ${users[1]!.userName}님이 입력 중...`;
  return '여러 명이 입력 중...';
}
