'use client';

import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';

interface UseSocketResult {
  socket: Socket | null;
  isConnected: boolean;
}

const API_URL = process.env['NEXT_PUBLIC_API_URL'] ?? 'http://localhost:3001';

export function useSocket(): UseSocketResult {
  const [isConnected, setIsConnected] = useState(false);
  const [socket, setSocket] = useState<Socket | null>(null);
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    let cancelled = false;

    fetch('/api/socket-token')
      .then((r) => {
        if (!r.ok) throw new Error('Not authenticated');
        return r.json();
      })
      .then((json: { token: string }) => {
        if (cancelled) return;

        // 이미 연결된 소켓이 있으면 재사용
        if (socketRef.current?.connected) {
          setSocket(socketRef.current);
          setIsConnected(true);
          return;
        }

        const s = io(API_URL, {
          auth: { token: json.token },
          reconnection: true,
          reconnectionAttempts: 10,
          reconnectionDelay: 1000,
        });

        s.on('connect', () => {
          if (cancelled) return;
          setIsConnected(true);
          autoJoinChannels(s);
        });

        s.on('disconnect', () => {
          if (!cancelled) setIsConnected(false);
        });

        socketRef.current = s;
        if (!cancelled) setSocket(s);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
        setSocket(null);
        setIsConnected(false);
      }
    };
  }, []); // 마운트 시 1회

  return { socket, isConnected };
}

async function autoJoinChannels(s: Socket) {
  try {
    // 클래스 채널
    const classesRes = await fetch('/api/v1/classes');
    if (classesRes.ok) {
      const classesJson = await classesRes.json() as { data: { classId: string }[] };
      for (const cls of classesJson.data) {
        const chRes = await fetch(`/api/v1/classes/${cls.classId}/channels`);
        if (!chRes.ok) continue;
        const chJson = await chRes.json() as { data: { id: string }[] };
        for (const ch of chJson.data) {
          s.emit('chat:channel:join', ch.id);
        }
      }
    }

    // DM 채널
    const dmRes = await fetch('/api/v1/dm');
    if (dmRes.ok) {
      const dmJson = await dmRes.json() as { data: { channelId: string }[] };
      for (const dm of dmJson.data) {
        s.emit('chat:channel:join', dm.channelId);
      }
    }
  } catch {
    // 자동 join 실패는 무시 (메인 기능 방해하지 않음)
  }
}
