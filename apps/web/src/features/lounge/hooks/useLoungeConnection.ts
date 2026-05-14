'use client';
import { useCallback, useState } from 'react';

interface LoungeConnection {
  token: string;
  roomName: string;
  serverUrl: string;
  loungeCharacter: string;
  loungeColorHue: number;
}

/**
 * 라운지 토큰 fetch. 호출처가 connect/disconnect 토글.
 * 강의 탭과의 상호 배타는 호출처(AppShell)에서 활성 LiveKitRoom 상태로 가드.
 */
export function useLoungeConnection(classId: string | null) {
  const [connection, setConnection] = useState<LoungeConnection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);

  const connect = useCallback(async () => {
    if (!classId) return;
    setIsConnecting(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/livekit/lounge/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null) as { error?: { message?: string } } | null;
        setError(j?.error?.message ?? '연결 실패');
        return;
      }
      const json = await res.json() as { data: LoungeConnection };
      setConnection(json.data);
    } catch {
      setError('네트워크 오류');
    } finally {
      setIsConnecting(false);
    }
  }, [classId]);

  const disconnect = useCallback(() => {
    setConnection(null);
    setError(null);
  }, []);

  return { connection, error, isConnecting, connect, disconnect };
}
