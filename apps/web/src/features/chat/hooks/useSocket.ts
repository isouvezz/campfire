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
