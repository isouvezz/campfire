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
  // ALEX(AI 튜터) 봇 id — 봇은 presence/heartbeat가 없어 항상 오프라인으로 떨어지므로,
  // 전역(사이드바·메시지 아바타·프로필 팝업)에서 항상 온라인으로 보이도록 id를 1회 조회해 둔다.
  // 봇 미설정 시 data:null → alexBotId는 null로 남고 기존 동작과 동일.
  const [alexBotId, setAlexBotId] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/dm/alex')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled && json?.data?.bot?.id) setAlexBotId(json.data.bot.id as string);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!socket) return;

    // 초기 연결 및 재연결 시 현재 온라인 사용자 목록 수신.
    // Map을 교체(replace)하여 소켓 끊김 사이에 쌓인 stale 항목을 제거.
    // 서버(presence-handler.ts)는 매 소켓 연결마다 presence:initial 전체 스냅샷을 push하므로 안전.
    function handlePresenceInitial(users: { userId: string; status: string; statusMessage: string | null; statusEmoji: string | null }[]) {
      const next = new Map<string, UserPresenceInfo>();
      for (const u of users) {
        next.set(u.userId, { status: u.status, statusMessage: u.statusMessage, statusEmoji: u.statusEmoji });
      }
      setPresenceMap(next);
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

  // user-status-change CustomEvent 구독 — 본인 status를 socket broadcast 도착 전이라도 즉시 갱신.
  // 본인의 useAutoIdle/manual change → CustomEvent → 즉시 self 반영 → 멤버 패널/사이드바 즉시 동기화.
  // socket presence:update가 같은 값으로 도착하면 idempotent.
  useEffect(() => {
    if (!currentUserId) return;
    function handleStatusEvent(e: Event) {
      const detail = (e as CustomEvent).detail as { status?: string; statusMessage?: string | null; statusEmoji?: string | null } | undefined;
      setPresenceMap((prev) => {
        const next = new Map(prev);
        const existing = next.get(currentUserId!) ?? { status: 'online', statusMessage: null, statusEmoji: null };
        const nextStatus = typeof detail?.status === 'string' ? detail.status.toLowerCase() : existing.status;
        // INVISIBLE은 broadcast 단계에서 offline으로 보이지만 self UI에선 사용자 의도 그대로 보임 (자기는 자기 invisible 알아야 함).
        const merged: UserPresenceInfo = {
          status: nextStatus,
          statusMessage: detail && 'statusMessage' in detail ? (detail.statusMessage ?? null) : existing.statusMessage,
          statusEmoji: detail && 'statusEmoji' in detail ? (detail.statusEmoji ?? null) : existing.statusEmoji,
        };
        next.set(currentUserId!, merged);
        return next;
      });
    }
    window.addEventListener('user-status-change', handleStatusEvent);
    return () => window.removeEventListener('user-status-change', handleStatusEvent);
  }, [currentUserId]);

  const isOnline = useCallback((userId: string): boolean => {
    if (alexBotId && userId === alexBotId) return true;
    return presenceMap.has(userId);
  }, [presenceMap, alexBotId]);

  const getUserStatus = useCallback((userId: string): string => {
    // ALEX(봇)는 presence가 없으므로 항상 온라인으로 고정 표시 — 전역 일관(사이드바/메시지/팝업).
    if (alexBotId && userId === alexBotId) {
      return 'online';
    }
    // self는 presenceMap에 있어야 정확. 없으면 socket race로 잠깐 'online' fallback (Phase 1 도입 시 hardcoded됐던 부분 — Phase 1 후속 fix에서 user-status-change listener로 보강됨).
    if (currentUserId && userId === currentUserId && !presenceMap.has(userId)) {
      return 'online';
    }
    return presenceMap.get(userId)?.status ?? 'offline';
  }, [presenceMap, currentUserId, alexBotId]);

  const getUserPresence = useCallback((userId: string): UserPresenceInfo | null => {
    return presenceMap.get(userId) ?? null;
  }, [presenceMap]);

  return { presenceMap, isOnline, getUserStatus, getUserPresence };
}
