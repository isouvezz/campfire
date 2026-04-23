'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Socket } from 'socket.io-client';

interface UserPresenceInfo {
  status: string; // online, idle, dnd, offline
  statusMessage: string | null;
  statusEmoji: string | null;
}

type PresenceMap = Map<string, UserPresenceInfo>;

export function usePresence(socket: Socket | null) {
  const [presenceMap, setPresenceMap] = useState<PresenceMap>(new Map());

  useEffect(() => {
    if (!socket) return;

    function handlePresenceUpdate(payload: { userId: string; status: string; statusMessage?: string | null; statusEmoji?: string | null }) {
      setPresenceMap((prev) => {
        const next = new Map(prev);
        if (payload.status === 'offline') {
          next.delete(payload.userId);
        } else {
          next.set(payload.userId, {
            status: payload.status,
            statusMessage: payload.statusMessage ?? null,
            statusEmoji: payload.statusEmoji ?? null,
          });
        }
        return next;
      });
    }

    socket.on('presence:update', handlePresenceUpdate);
    return () => { socket.off('presence:update', handlePresenceUpdate); };
  }, [socket]);

  const isOnline = useCallback((userId: string): boolean => {
    return presenceMap.has(userId);
  }, [presenceMap]);

  const getUserStatus = useCallback((userId: string): string => {
    return presenceMap.get(userId)?.status ?? 'offline';
  }, [presenceMap]);

  const getUserPresence = useCallback((userId: string): UserPresenceInfo | null => {
    return presenceMap.get(userId) ?? null;
  }, [presenceMap]);

  return { presenceMap, isOnline, getUserStatus, getUserPresence };
}
