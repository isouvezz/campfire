'use client';

import { useCallback, useState } from 'react';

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
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [participants, setParticipants] = useState<Map<string, Participant[]>>(new Map());
  const [isConnecting, setIsConnecting] = useState(false);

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

  const join = useCallback(async (channelId: string) => {
    if (isConnecting) return; // 더블클릭 방지
    setIsConnecting(true);
    const res = await fetch(`/api/v1/voice/${channelId}/join`, { method: 'POST' });
    if (res.ok) {
      const json = await res.json() as { data: VoiceConnection };
      setConnection(json.data);
      setActiveChannelId(channelId);
    }
    setIsConnecting(false);
  }, []);

  const leave = useCallback(async () => {
    if (activeChannelId) {
      await fetch(`/api/v1/voice/${activeChannelId}/leave`, { method: 'POST' });
    }
    setConnection(null);
    setActiveChannelId(null);
  }, [activeChannelId]);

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
