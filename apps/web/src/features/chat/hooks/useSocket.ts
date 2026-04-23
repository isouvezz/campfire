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
  const joinedChannelsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;

    fetch('/api/socket-token')
      .then((r) => {
        if (!r.ok) throw new Error('Not authenticated');
        return r.json();
      })
      .then((json: { token: string }) => {
        if (cancelled) return;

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
          // reconnect 시 이전에 join했던 채널 재가입
          for (const chId of joinedChannelsRef.current) {
            s.emit('chat:channel:join', chId);
          }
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
  }, []);

  // 외부에서 호출: 채널 목록이 로드되면 소켓 룸 join
  useEffect(() => {
    if (!socket) return;

    function handleJoinChannels(e: Event) {
      const channelIds = (e as CustomEvent).detail as string[];
      const newIds = channelIds.filter((id) => !joinedChannelsRef.current.has(id));
      if (newIds.length === 0) return;

      // 배치 join — 1회 소켓 이벤트로 여러 채널 join (서버 DB 3쿼리로 완료)
      socket!.emit('chat:channels:join-batch', newIds);
      for (const id of newIds) {
        joinedChannelsRef.current.add(id);
      }
    }

    window.addEventListener('socket-join-channels', handleJoinChannels);
    return () => window.removeEventListener('socket-join-channels', handleJoinChannels);
  }, [socket]);

  return { socket, isConnected };
}
