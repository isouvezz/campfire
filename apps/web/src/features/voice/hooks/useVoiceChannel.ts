'use client';

import { useCallback, useRef, useState } from 'react';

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

  const setActiveChannelId = useCallback((id: string | null) => {
    activeChannelIdRef.current = id;
    _setActiveChannelId(id);
  }, []);

  // 보이스 채널 참여자 목록 폴링
  const fetchParticipants = useCallback(async (channelIds: string[]) => {
    const map = new Map<string, Participant[]>();
    for (const id of channelIds) {
      const res = await fetch(`/api/v1/voice/${id}/participants`);
      if (res.ok) {
        const json = await res.json() as { data: Participant[] };
        if (json.data.length > 0) {
          map.set(id, json.data);
        }
      }
    }
    setParticipants(map);
  }, []);

  const connectingRef = useRef(false);

  const join = useCallback(async (channelId: string) => {
    if (connectingRef.current) return; // 더블클릭 방지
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
      }
    } finally {
      setIsConnecting(false);
      connectingRef.current = false;
    }
  }, []);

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
  }, []);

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
