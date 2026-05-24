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

  // 수신: 다른 사용자가 타이핑 중
  useEffect(() => {
    if (!socket) return;

    function handleTyping(payload: { channelId: string; userId: string; userName: string }) {
      if (payload.channelId !== channelId) return;

      setTypingUsers((prev) => {
        const filtered = prev.filter((u) => u.userId !== payload.userId);
        return [...filtered, { userId: payload.userId, userName: payload.userName, expiresAt: Date.now() + 3000 }];
      });
    }

    function handleTypingStop(payload: { channelId: string; userId: string }) {
      if (payload.channelId !== channelId) return;
      setTypingUsers((prev) => prev.filter((u) => u.userId !== payload.userId));
    }

    socket.on('chat:typing', handleTyping);
    socket.on('chat:typing:stop', handleTypingStop);
    return () => {
      socket.off('chat:typing', handleTyping);
      socket.off('chat:typing:stop', handleTypingStop);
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
