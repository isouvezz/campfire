'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

interface VoiceConnection {
  token: string;
  roomName: string;
  livekitUrl: string;
  channelName: string;
}

interface Participant {
  userId: string;
  userName: string;
}

export function useVoiceChannel() {
  const [connection, setConnection] = useState<VoiceConnection | null>(null);
  const [activeChannelId, _setActiveChannelId] = useState<string | null>(null);
  const [participants, setParticipants] = useState<Map<string, Participant[]>>(new Map());
  const [isConnecting, setIsConnecting] = useState(false);
  const activeChannelIdRef = useRef<string | null>(null);
  const voiceChannelIdsRef = useRef<string[]>([]);

  const setActiveChannelId = useCallback((id: string | null) => {
    activeChannelIdRef.current = id;
    _setActiveChannelId(id);
  }, []);

  // 보이스 채널 참여자 목록 조회
  const fetchParticipants = useCallback(async (channelIds?: string[]) => {
    const ids = channelIds ?? voiceChannelIdsRef.current;
    if (ids.length === 0) return;

    // channelIds가 전달되면 ref 업데이트 (폴링에서 사용)
    if (channelIds) {
      voiceChannelIdsRef.current = channelIds;
    }

    const map = new Map<string, Participant[]>();
    for (const id of ids) {
      try {
        const res = await fetch(`/api/v1/voice/${id}/participants`);
        if (res.ok) {
          const json = await res.json() as { data: Participant[] };
          if (json.data.length > 0) {
            map.set(id, json.data);
          }
        }
      } catch {
        // 네트워크 에러 — 폴링이므로 무시
      }
    }
    setParticipants(map);
  }, []);

  // 10초 간격 폴링 (보이스 채널이 있을 때만)
  useEffect(() => {
    if (voiceChannelIdsRef.current.length === 0) return;

    const interval = setInterval(() => {
      fetchParticipants();
    }, 10000);

    return () => clearInterval(interval);
  }, [fetchParticipants, participants]); // participants가 바뀌면 interval 재설정 (channelIds 변경 감지)

  const connectingRef = useRef(false);

  const join = useCallback(async (channelId: string) => {
    if (connectingRef.current) return;
    connectingRef.current = true;
    setIsConnecting(true);
    try {
      // 이미 다른 채널에 접속 중이면 먼저 나감
      if (activeChannelIdRef.current) {
        await fetch(`/api/v1/voice/${activeChannelIdRef.current}/leave`, { method: 'POST' }).catch(() => {});
      }
      const res = await fetch(`/api/v1/voice/${channelId}/join`, { method: 'POST' });
      if (res.ok) {
        const json = await res.json() as { data: VoiceConnection };
        setConnection(json.data);
        setActiveChannelId(channelId);
        // join 후 즉시 참여자 목록 갱신
        setTimeout(() => fetchParticipants(), 500);
      }
    } finally {
      setIsConnecting(false);
      connectingRef.current = false;
    }
  }, [fetchParticipants, setActiveChannelId]);

  const leave = useCallback(async () => {
    try {
      if (activeChannelIdRef.current) {
        await fetch(`/api/v1/voice/${activeChannelIdRef.current}/leave`, { method: 'POST' });
      }
    } catch {
      // leave failure is non-critical
    }
    setConnection(null);
    setActiveChannelId(null);
    // leave 후 즉시 참여자 목록 갱신
    setTimeout(() => fetchParticipants(), 500);
  }, [fetchParticipants, setActiveChannelId]);

  return {
    connection,
    activeChannelId,
    participants,
    isConnecting,
    join,
    leave,
    fetchParticipants,
  };
}
