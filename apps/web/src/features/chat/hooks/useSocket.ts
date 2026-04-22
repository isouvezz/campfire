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
  const socketRef = useRef<Socket | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);
  const initRef = useRef(false);

  useEffect(() => {
    // 한 번만 초기화
    if (initRef.current) return;
    initRef.current = true;

    // 토큰 획득 후 소켓 연결
    fetch('/api/socket-token')
      .then((r) => {
        if (!r.ok) throw new Error('Not authenticated');
        return r.json();
      })
      .then((json: { token: string }) => {
        const s = io(API_URL, {
          auth: { token: json.token },
          reconnection: true,
          reconnectionAttempts: 10,
          reconnectionDelay: 1000,
        });

        s.on('connect', () => {
          setIsConnected(true);

          // 모든 채널에 자동 join (안읽은 수 + 실시간 알림 수신)
          // 1. 클래스 채널
          fetch('/api/v1/classes')
            .then((r) => r.ok ? r.json() : null)
            .then(async (classesJson) => {
              if (!classesJson?.data) return;
              for (const cls of classesJson.data as { classId: string }[]) {
                const chRes = await fetch(`/api/v1/classes/${cls.classId}/channels`);
                if (!chRes.ok) continue;
                const chJson = await chRes.json() as { data: { id: string }[] };
                for (const ch of chJson.data) {
                  s.emit('chat:channel:join', ch.id);
                }
              }
            })
            .catch(() => {});

          // 2. DM 채널
          fetch('/api/v1/dm')
            .then((r) => r.ok ? r.json() : null)
            .then((json) => {
              if (json?.data) {
                for (const dm of json.data as { channelId: string }[]) {
                  s.emit('chat:channel:join', dm.channelId);
                }
              }
            })
            .catch(() => {});
        });

        s.on('disconnect', () => {
          setIsConnected(false);
        });

        socketRef.current = s;
        setSocket(s);
      })
      .catch(() => {
        // 미인증 상태 — 소켓 연결하지 않음
      });

    return () => {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, []);

  return { socket, isConnected };
}
