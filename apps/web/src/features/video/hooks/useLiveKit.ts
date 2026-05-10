'use client';

import { useCallback, useState } from 'react';
import { extractConnectionError, extractTokenError } from './_lib';

interface LiveKitConnection {
  token: string;
  livekitUrl: string;
  roomName: string;
  /** 운영의 `recording.enabled` 시스템 설정. 비활성 시 강사가 봐도 녹화 UI 노출 안 함. */
  recordingEnabled: boolean;
}

interface UseLiveKitResult {
  connection: LiveKitConnection | null;
  isConnecting: boolean;
  error: string | null;
  connect: (classId: string) => Promise<void>;
  disconnect: () => void;
}

export function useLiveKit(): UseLiveKitResult {
  const [connection, setConnection] = useState<LiveKitConnection | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connect = useCallback(async (classId: string) => {
    setIsConnecting(true);
    setError(null);

    try {
      const res = await fetch('/api/livekit/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => null) as unknown;
        throw new Error(extractTokenError(err));
      }

      const json = await res.json() as { data: LiveKitConnection };
      setConnection(json.data);
    } catch (e) {
      setError(extractConnectionError(e));
    } finally {
      setIsConnecting(false);
    }
  }, []);

  const disconnect = useCallback(() => {
    setConnection(null);
  }, []);

  return { connection, isConnecting, error, connect, disconnect };
}
