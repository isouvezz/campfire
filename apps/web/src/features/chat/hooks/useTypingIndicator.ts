'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';

interface TypingUser {
  userId: string;
  userName: string;
  expiresAt: number;
}

export function useTypingIndicator(channelId: string | null, socket: Socket | null) {
  const [typingUsers, setTypingUsers] = useState<TypingUser[]>([]);
  const lastEmitRef = useRef(0);
  const cleanupRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // (재)접속 직후 이 시각까지 도착하는 typing은 무시 — connectionStateRecovery가
  // 재생하는 오래된 typing이 "입장만 해도 입력중"으로 보이는 것 방지(서버 volatile 보강).
  const ignoreUntilRef = useRef(0);

  // 수신: 다른 사용자가 타이핑 중
  useEffect(() => {
    if (!socket) return;

    function handleTyping(payload: { channelId: string; userId: string; userName: string }) {
      if (payload.channelId !== channelId) return;
      if (Date.now() < ignoreUntilRef.current) return; // 재접속 직후 replay 잔여 무시

      setTypingUsers((prev) => {
        const filtered = prev.filter((u) => u.userId !== payload.userId);
        return [...filtered, { userId: payload.userId, userName: payload.userName, expiresAt: Date.now() + 3000 }];
      });
    }

    function handleTypingStop(payload: { channelId: string; userId: string }) {
      if (payload.channelId !== channelId) return;
      setTypingUsers((prev) => prev.filter((u) => u.userId !== payload.userId));
    }

    // (재)접속 시 쌓여 있던 typing 표시를 비우고, 직후 replay분을 잠시 무시.
    function handleConnect() {
      ignoreUntilRef.current = Date.now() + 1500;
      setTypingUsers([]);
    }

    socket.on('chat:typing', handleTyping);
    socket.on('chat:typing:stop', handleTypingStop);
    socket.on('connect', handleConnect);
    return () => {
      socket.off('chat:typing', handleTyping);
      socket.off('chat:typing:stop', handleTypingStop);
      socket.off('connect', handleConnect);
    };
  }, [socket, channelId]);

  // 3초 후 자동 제거
  useEffect(() => {
    cleanupRef.current = setInterval(() => {
      const now = Date.now();
      setTypingUsers((prev) => prev.filter((u) => u.expiresAt > now));
    }, 1000);

    return () => {
      if (cleanupRef.current) clearInterval(cleanupRef.current);
    };
  }, []);

  // 채널 변경 시 초기화
  useEffect(() => {
    setTypingUsers([]);
  }, [channelId]);

  // 발신: 내가 타이핑 중임을 알림 (2초 쓰로틀)
  const emitTyping = useCallback(() => {
    if (!socket?.connected || !channelId) return;
    const now = Date.now();
    if (now - lastEmitRef.current < 2000) return;
    lastEmitRef.current = now;
    socket.emit('chat:typing:start', channelId);
  }, [socket, channelId]);

  // 발신: 타이핑 종료 알림 (blur / 언마운트 시 호출)
  const emitTypingStop = useCallback(() => {
    if (!socket?.connected || !channelId) return;
    lastEmitRef.current = 0; // 쓰로틀 리셋 — 다음 입력 시 즉시 재발신 가능
    socket.emit('chat:typing:stop', channelId);
  }, [socket, channelId]);

  const typingText = formatTypingText(typingUsers);

  return { typingText, emitTyping, emitTypingStop };
}

function formatTypingText(users: TypingUser[]): string | null {
  if (users.length === 0) return null;
  if (users.length === 1) return `${users[0]!.userName}님이 입력 중...`;
  if (users.length === 2) return `${users[0]!.userName}, ${users[1]!.userName}님이 입력 중...`;
  return '여러 명이 입력 중...';
}
