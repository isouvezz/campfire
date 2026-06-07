'use client';

import { useCallback, useState } from 'react';
import { extractConnectionError, extractTokenError } from './_lib';
import { getDeviceId } from '@/lib/device-id';

type LectureMode = 'publisher' | 'viewer';

/** 연결 끊김 사유 — 'ended': 강의 종료(ROOM_DELETED), 'lost': 네트워크·서버 오류 */
export type DisconnectReason = 'ended' | 'lost';

interface LiveKitConnection {
  token: string;
  livekitUrl: string;
  roomName: string;
  /** 운영의 `recording.enabled` 시스템 설정. 비활성 시 강사가 봐도 녹화 UI 노출 안 함. */
  recordingEnabled: boolean;
  /** server가 결정한 모드 — viewer면 canPublish:false. */
  mode: LectureMode;
  /** 강의 열기 시 선택된 AI 요약 활성화 여부 — SttBridge 게이트용. */
  aiSummaryEnabled: boolean;
}

interface UseLiveKitResult {
  connection: LiveKitConnection | null;
  isConnecting: boolean;
  error: string | null;
  /** 마지막 연결 끊김 사유. 재입장 성공 시 null로 리셋됨. */
  lastDisconnectReason: DisconnectReason | null;
  /**
   * 강의 LiveKit 연결.
   * @param classId 클래스 ID
   * @param requestedMode 'auto'(default): 본인 publisher 활성 시 자동 viewer.
   *   'publisher' 명시 시 기존 다른 device 강제 disconnect(LiveKit 정책).
   *   'viewer' 명시 시 항상 viewer 발급.
   */
  connect: (classId: string, requestedMode?: 'auto' | LectureMode) => Promise<void>;
  disconnect: (reason?: DisconnectReason) => void;
}

export function useLiveKit(): UseLiveKitResult {
  const [connection, setConnection] = useState<LiveKitConnection | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastDisconnectReason, setLastDisconnectReason] = useState<DisconnectReason | null>(null);

  const connect = useCallback(async (classId: string, requestedMode: 'auto' | LectureMode = 'auto') => {
    setIsConnecting(true);
    setError(null);
    setLastDisconnectReason(null);

    try {
      const res = await fetch('/api/livekit/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId, mode: requestedMode, deviceId: getDeviceId() }),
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

  const disconnect = useCallback((reason?: DisconnectReason) => {
    if (reason) setLastDisconnectReason(reason);
    setConnection(null);
  }, []);

  return { connection, isConnecting, error, lastDisconnectReason, connect, disconnect };
}
