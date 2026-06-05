'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import {
  buildParticipantsMap,
  computePollingJitterMs,
  extractJoinError,
  getTokenRefreshDelayMs,
  parseParticipantStates,
  POLLING_BASE_INTERVAL_MS,
  type Participant,
  type ParticipantUiState,
} from './_lib';

interface VoiceConnection {
  token: string;
  roomName: string;
  livekitUrl: string;
  channelName: string;
}

export function useVoiceChannel(socket?: Socket | null) {
  const [connection, setConnection] = useState<VoiceConnection | null>(null);
  const [activeChannelId, _setActiveChannelId] = useState<string | null>(null);
  // 접속한 음성채널이 속한 classId — FloatingVoiceBar 복귀 URL이 현재 라우트가 아닌
  // 채널 소속 클래스를 가리키도록 join 시점에 저장(크로스클래스·전역 DM 복귀 깨짐 방지).
  const [activeChannelClassId, setActiveChannelClassId] = useState<string | null>(null);
  const [participants, setParticipants] = useState<Map<string, Participant[]>>(new Map());
  const [isConnecting, setIsConnecting] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [participantStates, setParticipantStates] = useState<Map<string, ParticipantUiState>>(new Map());
  const activeChannelIdRef = useRef<string | null>(null);
  const voiceChannelIdsRef = useRef<string[]>([]);
  const mountedRef = useRef(true);

  const setActiveChannelId = useCallback((id: string | null) => {
    activeChannelIdRef.current = id;
    _setActiveChannelId(id);
  }, []);

  // unmount 감지
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // LiveKit 참여자 오디오 상태 구독 (뮤트/스피킹 인디케이터)
  useEffect(() => {
    function handleStates(e: Event) {
      const states = (e as CustomEvent).detail as { identity: string; isMicrophoneEnabled: boolean; isSpeaking: boolean }[];
      setParticipantStates(parseParticipantStates(states));
    }
    window.addEventListener('voice-participant-states', handleStates);
    return () => window.removeEventListener('voice-participant-states', handleStates);
  }, []);

  // 브라우저 종료/탭 닫기 시 leave 전송 (CRITICAL: stale record 방지).
  // sendBeacon이 best-effort라 모바일 백그라운드/강제종료에서 누락 가능 → fetch keepalive fallback.
  // 둘 다 실패 시 LiveKit webhook participant_left + voice-participant-sync cron(2분) 2-layer 안전망.
  useEffect(() => {
    function handleBeforeUnload() {
      const chId = activeChannelIdRef.current;
      if (!chId) return;
      const url = `/api/v1/voice/${chId}/leave`;
      const ok = navigator.sendBeacon?.(url, '');
      if (!ok) {
        // sendBeacon 실패(quota 등) → fetch keepalive로 보강.
        void fetch(url, { method: 'POST', keepalive: true }).catch(() => { /* silent */ });
      }
    }
    window.addEventListener('beforeunload', handleBeforeUnload);
    // 모바일 Safari는 pagehide도 같이 listen (beforeunload 미발화 케이스)
    window.addEventListener('pagehide', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
    };
  }, []);

  // 보이스 채널 참여자 목록 조회 (병렬)
  const fetchParticipants = useCallback(async (channelIds?: string[]) => {
    const ids = channelIds ?? voiceChannelIdsRef.current;
    if (ids.length === 0) return;

    if (channelIds) {
      voiceChannelIdsRef.current = channelIds;
    }

    try {
      const results = await Promise.all(
        ids.map(async (id) => {
          try {
            const res = await fetch(`/api/v1/voice/${id}/participants`);
            if (res.ok) {
              const json = await res.json() as { data: Participant[] };
              return { id, data: json.data };
            }
          } catch { /* 폴링 — 무시 */ }
          return { id, data: [] as Participant[] };
        }),
      );

      if (!mountedRef.current) return;

      setParticipants(buildParticipantsMap(results));
    } catch {
      // 전체 실패 — 무시
    }
  }, []);

  // 토큰 갱신 (TTL 4시간 → 3.5시간 후 자동 갱신)
  const tokenRefreshRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!connection || !activeChannelIdRef.current) {
      if (tokenRefreshRef.current) {
        clearTimeout(tokenRefreshRef.current);
        tokenRefreshRef.current = null;
      }
      return;
    }

    const channelId = activeChannelIdRef.current;
    tokenRefreshRef.current = setTimeout(async () => {
      if (!mountedRef.current || !activeChannelIdRef.current) return;
      try {
        const res = await fetch(`/api/v1/voice/${channelId}/join`, { method: 'POST' });
        if (res.ok && mountedRef.current) {
          const json = await res.json() as { data: VoiceConnection };
          setConnection(json.data);
        }
      } catch { /* 갱신 실패 — 다음 주기에 재시도 */ }
    }, getTokenRefreshDelayMs());

    return () => {
      if (tokenRefreshRef.current) {
        clearTimeout(tokenRefreshRef.current);
        tokenRefreshRef.current = null;
      }
    };
  }, [connection]);

  // 10초 간격 폴링 — voiceChannelIds를 state로 관리하여 effect 트리거
  const [pollingIds, setPollingIds] = useState<string[]>([]);

  useEffect(() => {
    if (pollingIds.length === 0) return;

    // 즉시 1회 조회 + 이후 30초(+jitter) 간격 폴링
    fetchParticipants();
    const jitter = computePollingJitterMs();
    const interval = setInterval(() => {
      fetchParticipants();
    }, POLLING_BASE_INTERVAL_MS + jitter); // jitter로 동시 폴링 방지

    return () => clearInterval(interval);
  }, [pollingIds, fetchParticipants]);

  // socket event + presence event + 자동 폴링이 1초 안에 동시 발생할 수 있어 burst 발생
  // (50명 채널에서 join/leave 시 2-3 parallel fetch). 300ms debounce로 합침.
  const debouncedFetchRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const debouncedFetch = useCallback(() => {
    if (debouncedFetchRef.current) clearTimeout(debouncedFetchRef.current);
    debouncedFetchRef.current = setTimeout(() => { fetchParticipants(); }, 300);
  }, [fetchParticipants]);

  // 소켓으로 타인의 join/leave를 즉시 감지 → 폴링 대기 없이 갱신
  useEffect(() => {
    if (!socket) return;

    function handleParticipantChanged() {
      debouncedFetch();
    }

    socket.on('voice:participant:changed', handleParticipantChanged);
    return () => { socket.off('voice:participant:changed', handleParticipantChanged); };
  }, [socket, debouncedFetch]);

  // 소켓 재연결 시 참여자 목록 즉시 재동기화 — 끊김 동안 놓친 join/leave 브로드캐스트 보강.
  useEffect(() => {
    if (!socket) return;
    function handleReconnect() { debouncedFetch(); }
    socket.on('connect', handleReconnect);
    return () => { socket.off('connect', handleReconnect); };
  }, [socket, debouncedFetch]);

  // 본인이 voice 채널에 입장한 상태에서 LiveKit SDK가 다른 참가자의 disconnect를
  // 감지하면 즉시 사이드바 refetch. socket 이벤트 누락 또는 webhook race fallback.
  useEffect(() => {
    function handlePresenceChanged() {
      debouncedFetch();
    }
    window.addEventListener('voice-room-presence-changed', handlePresenceChanged);
    return () => window.removeEventListener('voice-room-presence-changed', handlePresenceChanged);
  }, [debouncedFetch]);

  const startPolling = useCallback((channelIds: string[]) => {
    voiceChannelIdsRef.current = channelIds;
    setPollingIds(channelIds);
    fetchParticipants(channelIds);
  }, [fetchParticipants]);

  const connectingRef = useRef(false);

  const join = useCallback(async (channelId: string, classId: string) => {
    if (connectingRef.current) return;

    // 이미 같은 채널에 접속 중이면 무시 (re-join 방지)
    if (activeChannelIdRef.current === channelId) return;

    connectingRef.current = true;
    setIsConnecting(true);
    setJoinError(null);

    try {
      // 새 채널 먼저 join 시도 (실패 시 기존 채널 유지)
      const res = await fetch(`/api/v1/voice/${channelId}/join`, { method: 'POST' });

      if (!res.ok) {
        const err = await res.json().catch(() => null) as unknown;
        setJoinError(extractJoinError(err));
        return;
      }

      // join 성공 → 기존 채널 leave
      const prevChannelId = activeChannelIdRef.current;
      if (prevChannelId) {
        await fetch(`/api/v1/voice/${prevChannelId}/leave`, { method: 'POST' }).catch(() => {});
        socket?.emit('voice:participant:left', prevChannelId);
      }

      const json = await res.json() as { data: VoiceConnection };
      if (!mountedRef.current) return;

      setConnection(json.data);
      setActiveChannelId(channelId);
      setActiveChannelClassId(classId);

      // 소켓으로 타 사용자에게 알림 + 즉시 갱신
      socket?.emit('voice:participant:joined', channelId);
      setTimeout(() => { if (mountedRef.current) fetchParticipants(); }, 300);
    } catch {
      setJoinError('네트워크 오류');
    } finally {
      setIsConnecting(false);
      connectingRef.current = false;
    }
  }, [fetchParticipants, setActiveChannelId, socket]);

  const leave = useCallback(async () => {
    const chId = activeChannelIdRef.current;
    setConnection(null);
    setActiveChannelId(null);
    setActiveChannelClassId(null);

    try {
      if (chId) {
        await fetch(`/api/v1/voice/${chId}/leave`, { method: 'POST' });
        socket?.emit('voice:participant:left', chId);
      }
    } catch {
      // leave failure is non-critical
    }

    // leave 후 참여자 목록 갱신
    setTimeout(() => { if (mountedRef.current) fetchParticipants(); }, 300);
  }, [fetchParticipants, setActiveChannelId, socket]);

  return {
    connection,
    activeChannelId,
    activeChannelClassId,
    participants,
    participantStates,
    isConnecting,
    joinError,
    join,
    leave,
    fetchParticipants: startPolling,
  };
}
