'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Socket } from 'socket.io-client';

interface UserPresenceInfo {
  status: string; // online, idle, dnd, offline
  statusMessage: string | null;
  statusEmoji: string | null;
}

type PresenceMap = Map<string, UserPresenceInfo>;

export function usePresence(socket: Socket | null, currentUserId?: string) {
  const [presenceMap, setPresenceMap] = useState<PresenceMap>(new Map());

  useEffect(() => {
    if (!socket) return;

    // 초기 연결 시 현재 온라인 사용자 목록 수신
    function handlePresenceInitial(users: { userId: string; status: string; statusMessage: string | null; statusEmoji: string | null }[]) {
      setPresenceMap((prev) => {
        const next = new Map(prev);
        for (const u of users) {
          next.set(u.userId, { status: u.status, statusMessage: u.statusMessage, statusEmoji: u.statusEmoji });
        }
        return next;
      });
    }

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

    socket.on('presence:initial', handlePresenceInitial);
    socket.on('presence:update', handlePresenceUpdate);
    return () => {
      socket.off('presence:initial', handlePresenceInitial);
      socket.off('presence:update', handlePresenceUpdate);
    };
  }, [socket]);

  const isOnline = useCallback((userId: string): boolean => {
    return presenceMap.has(userId);
  }, [presenceMap]);

  const getUserStatus = useCallback((userId: string): string => {
    // 본인은 항상 온라인 (presence:initial에 자기 자신이 포함 안 될 수 있음)
    if (currentUserId && userId === currentUserId && !presenceMap.has(userId)) {
      return 'online';
    }
    return presenceMap.get(userId)?.status ?? 'offline';
  }, [presenceMap, currentUserId]);

  const getUserPresence = useCallback((userId: string): UserPresenceInfo | null => {
    return presenceMap.get(userId) ?? null;
  }, [presenceMap]);

  return { presenceMap, isOnline, getUserStatus, getUserPresence };
}
