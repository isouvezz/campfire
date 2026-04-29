'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';

interface VoiceConnection {
  token: string;
  roomName: string;
  livekitUrl: string;
  channelName: string;
  audioEnabled?: boolean;
  videoEnabled?: boolean;
}

interface Participant {
  userId: string;
  userName: string;
}

export function useVoiceChannel(socket?: Socket | null) {
  const [connection, setConnection] = useState<VoiceConnection | null>(null);
  const [activeChannelId, _setActiveChannelId] = useState<string | null>(null);
  const [participants, setParticipants] = useState<Map<string, Participant[]>>(new Map());
  const [isConnecting, setIsConnecting] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [participantStates, setParticipantStates] = useState<Map<string, { isMuted: boolean; isSpeaking: boolean }>>(new Map());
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
      const map = new Map<string, { isMuted: boolean; isSpeaking: boolean }>();
      for (const s of states) {
        map.set(s.identity, { isMuted: !s.isMicrophoneEnabled, isSpeaking: s.isSpeaking });
      }
      setParticipantStates(map);
    }
    window.addEventListener('voice-participant-states', handleStates);
    return () => window.removeEventListener('voice-participant-states', handleStates);
  }, []);

  // 브라우저 종료/탭 닫기 시 sendBeacon으로 leave 전송 (CRITICAL: stale record 방지)
  useEffect(() => {
    function handleBeforeUnload() {
      const chId = activeChannelIdRef.current;
      if (chId) {
        navigator.sendBeacon(`/api/v1/voice/${chId}/leave`, '');
      }
    }
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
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

      const map = new Map<string, Participant[]>();
      for (const r of results) {
        map.set(r.id, r.data);
      }
      setParticipants(map);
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
    }, 3.5 * 60 * 60 * 1000); // 3시간 30분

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
    const jitter = Math.floor(Math.random() * 5000);
    const interval = setInterval(() => {
      fetchParticipants();
    }, 30000 + jitter); // jitter로 동시 폴링 방지

    return () => clearInterval(interval);
  }, [pollingIds, fetchParticipants]);

  // 소켓으로 타인의 join/leave를 즉시 감지 → 폴링 대기 없이 갱신
  useEffect(() => {
    if (!socket) return;

    function handleParticipantChanged() {
      fetchParticipants();
    }

    socket.on('voice:participant:changed', handleParticipantChanged);
    return () => { socket.off('voice:participant:changed', handleParticipantChanged); };
  }, [socket, fetchParticipants]);

  const startPolling = useCallback((channelIds: string[]) => {
    voiceChannelIdsRef.current = channelIds;
    setPollingIds(channelIds);
    fetchParticipants(channelIds);
  }, [fetchParticipants]);

  const connectingRef = useRef(false);
  const [pendingChannel, setPendingChannel] = useState<{ channelId: string; name: string } | null>(null);

  const join = useCallback(async (channelId: string, opts?: { audioEnabled?: boolean; videoEnabled?: boolean }) => {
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
        const err = await res.json().catch(() => null) as { error?: { message?: string } } | null;
        setJoinError(err?.error?.message ?? '음성 채널 참여 실패');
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

      setConnection({
        ...json.data,
        audioEnabled: opts?.audioEnabled ?? false,
        videoEnabled: opts?.videoEnabled ?? false,
      });
      setActiveChannelId(channelId);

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

  const requestJoin = useCallback((channelId: string, channelName: string) => {
    if (activeChannelIdRef.current === channelId) return;
    setPendingChannel({ channelId, name: channelName });
  }, []);

  const cancelJoin = useCallback(() => {
    setPendingChannel(null);
  }, []);

  const confirmJoin = useCallback(async (opts: { audioEnabled: boolean; videoEnabled: boolean }) => {
    if (!pendingChannel) return;
    const channelId = pendingChannel.channelId;
    setPendingChannel(null);
    await join(channelId, opts);
  }, [join, pendingChannel]);

  const leave = useCallback(async () => {
    const chId = activeChannelIdRef.current;
    setConnection(null);
    setActiveChannelId(null);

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
    participants,
    participantStates,
    isConnecting,
    joinError,
    join,
    leave,
    fetchParticipants: startPolling,
    pendingChannel,
    requestJoin,
    cancelJoin,
    confirmJoin,
  };
}
