'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import type { Socket } from 'socket.io-client';
import { getSocket, disconnectSocket } from '@/lib/socket';

interface UseSocketResult {
  socket: Socket | null;
  isConnected: boolean;
}

export function useSocket(): UseSocketResult {
  const { data: session } = useSession();
  const userId = session?.user?.id;
  const [socket, setSocket] = useState<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    if (!userId) return;

    let cancelled = false;

    fetch('/api/socket-token')
      .then((r) => r.json())
      .then((json: { token: string }) => {
        if (cancelled) return;

        const s = getSocket(json.token);

        s.on('connect', () => {
          if (!cancelled) setIsConnected(true);
        });
        s.on('disconnect', () => {
          if (!cancelled) setIsConnected(false);
        });

        if (!s.connected) s.connect();

        setSocket(s);
      })
      .catch(console.error);

    return () => {
      cancelled = true;
      disconnectSocket();
      setSocket(null);
      setIsConnected(false);
    };
  }, [userId]); // userId는 안정적인 primitive

  return { socket, isConnected };
}
