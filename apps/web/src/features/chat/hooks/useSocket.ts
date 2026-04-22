'use client';

import { useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import type { Socket } from 'socket.io-client';
import { getSocket, disconnectSocket } from '@/lib/socket';

interface UseSocketResult {
  socket: Socket | null;
  isConnected: boolean;
}

export function useSocket(): UseSocketResult {
  const { data: session } = useSession();
  const socketRef = useRef<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    if (!session?.user) return;

    fetch('/api/socket-token')
      .then((r) => r.json())
      .then((json: { token: string }) => {
        const s = getSocket(json.token);
        socketRef.current = s;

        s.on('connect', () => setIsConnected(true));
        s.on('disconnect', () => setIsConnected(false));

        s.connect();
      })
      .catch(console.error);

    return () => {
      disconnectSocket();
      setIsConnected(false);
    };
  }, [session?.user]);

  return { socket: socketRef.current, isConnected };
}
