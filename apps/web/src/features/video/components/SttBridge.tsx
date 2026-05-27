'use client';

/**
 * SttBridge — LiveKit RoomContext 안에서 본인 마이크 트랙을 useStt에 전달.
 * docs/stt-pipeline.md § 5.4 useStt wiring.
 *
 * 강사가 강의실(class-{id}) publisher 모드 진입 시 자동으로 STT 시작.
 * 데이터 플레인은 브라우저 → Daglo VM 직결, sidecar uploader가 5min 주기로
 * OCI 업로드 + Campfire callback. UI 없는 백그라운드 동작.
 *
 * Phase 1 PoC 범위:
 *   - 강사 1명, 본인 마이크만 STT (system_settings.stt.recordStudents=false default)
 *   - 학생 마이크 분기는 Phase 3 (학생 동의 모달 + StudentConsent INSERT)
 */

import { useLocalParticipant } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { useEffect } from 'react';

import { useStt } from '@/hooks/useStt';

interface SttBridgeProps {
  /** STT 활성화 여부. 호출자가 강사 + publisher mode 판정. */
  enabled: boolean;
  classId: string | undefined;
  roomName: string | undefined;
}

export function SttBridge({ enabled, classId, roomName }: SttBridgeProps) {
  // 클라이언트 사이드 env 게이트 — 운영 .env에 NEXT_PUBLIC_STT_ENABLED=true 있어야 활성.
  // 빌드 타임에 인라인되므로 false인 환경(dev 등)에선 useStt 자체가 idle 유지.
  // bracket access — tsconfig strict의 noPropertyAccessFromIndexSignature 룰 준수.
  const clientEnabled = process.env['NEXT_PUBLIC_STT_ENABLED'] === 'true';

  const reallyEnabled = enabled && clientEnabled && !!classId && !!roomName;

  const { localParticipant } = useLocalParticipant();

  const micPub = localParticipant?.getTrackPublication(Track.Source.Microphone);
  const micTrack = micPub?.track?.mediaStreamTrack ?? null;

  const userName = localParticipant?.name ?? localParticipant?.identity ?? 'unknown';
  const participantId = localParticipant?.identity ?? 'unknown';

  const { status, lastError } = useStt({
    roomName: roomName ?? '',
    micTrack,
    userName,
    participantId,
    isModerator: true, // 호출자가 강사일 때만 SttBridge mount하도록 보장 (VideoRoom의 enabled prop)
    enabled: reallyEnabled,
  });

  // 운영 디버깅용 — Phase 2에서 client-log 모듈로 전송.
  useEffect(() => {
    if (status === 'idle') return;
    // eslint-disable-next-line no-console
    console.warn('[stt-bridge]', { classId, status, lastError });
  }, [classId, status, lastError]);

  return null;
}
