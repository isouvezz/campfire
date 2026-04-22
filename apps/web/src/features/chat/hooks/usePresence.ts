'use client';

import { useEffect, useState } from 'react';
import type { Socket } from 'socket.io-client';

type PresenceMap = Map<string, 'online' | 'offline'>;

export function usePresence(socket: Socket | null) {
  const [onlineUsers, setOnlineUsers] = useState<PresenceMap>(new Map());

  useEffect(() => {
    if (!socket) return;

    function handlePresenceUpdate(payload: { userId: string; status: 'online' | 'offline' }) {
      setOnlineUsers((prev) => {
        const next = new Map(prev);
        if (payload.status === 'online') {
          next.set(payload.userId, 'online');
        } else {
          next.delete(payload.userId);
        }
        return next;
      });
    }

    socket.on('presence:update', handlePresenceUpdate);
    return () => { socket.off('presence:update', handlePresenceUpdate); };
  }, [socket]);

  function isOnline(userId: string): boolean {
    return onlineUsers.has(userId);
  }

  return { onlineUsers, isOnline };
}
