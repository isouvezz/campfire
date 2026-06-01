'use client';

/**
 * SttBridge — LiveKit RoomContext 안에서 로컬 트랙을 useStt에 전달해 Daglo로 직결 송신.
 * docs/stt-multi-speaker.md (구조·플로우), docs/stt-pipeline.md § 5.4 (wiring).
 *
 * 동작 원칙:
 *   - 녹화(STT) 활성 코스라면 강사·학생 구분 없이 전원 마운트한다.
 *   - 단, 실제 WS 연결은 "마이크 ON(unmute)"일 때만 — 입장만으론 연결하지 않는다(메모리 부하 0).
 *     mute↔unmute는 micTrack ref 변화로 useStt가 connect/cleanup을 자동 처리한다.
 *   - 화자 구분은 Daglo config의 participant_id + is_moderator로 vosk 서버가 처리한다.
 *     (동일 room_id = 동일 코스 → 한 JSON 파일에 화자별 머지 → systemd 데몬이 5분마다 업로드)
 *   - 학생 녹화 허용 여부(system_settings.stt.recordStudents)는 백엔드 /api/v1/stt/session이
 *     권위적으로 게이팅한다(비강사 + 비허용 → 403). 클라는 403을 terminal로 받아 재시도하지 않는다.
 *   - 강사 화면공유 오디오는 별도 화자({identity}__screen)로 추가 송신한다.
 */

import { useLocalParticipant } from '@livekit/components-react';
import { Track } from 'livekit-client';

import { env } from '@/lib/env';
import { useStt } from '@/hooks/useStt';
import { resolveSttMicTrack, sttScreenParticipantId } from './_lib';

interface SttBridgeProps {
  classId: string | undefined;
  roomName: string | undefined;
  /** 클래스 STT(녹화) 활성 여부 — 강사·학생 무관 전원 공통. 실제 연결은 마이크 ON일 때만. */
  recordingActive: boolean;
  /** 로컬 사용자가 강의 모더레이터(강사류)인지 — Daglo config의 is_moderator 태깅용. */
  isModerator: boolean;
}

export function SttBridge({ classId, roomName, recordingActive, isModerator }: SttBridgeProps) {
  // 클라이언트 사이드 env 게이트 — 운영 .env에 NEXT_PUBLIC_STT_ENABLED=true 있어야 활성.
  // env 모듈 경유 (apps/web/src/lib/env.ts) — process.env 직접 참조 금지 룰 준수.
  const clientEnabled = env.stt.publicEnabled === 'true';
  const baseEnabled = recordingActive && clientEnabled && !!classId && !!roomName;

  const { localParticipant } = useLocalParticipant();

  const identity = localParticipant?.identity ?? 'unknown';
  const userName = localParticipant?.name ?? identity;

  // --- 마이크: unmute일 때만 송신 ---
  // isMicrophoneEnabled는 mute/unmute 시 useLocalParticipant 재렌더를 유발한다(코드베이스 공통 패턴).
  const micEnabled = localParticipant?.isMicrophoneEnabled ?? false;
  const micPub = localParticipant?.getTrackPublication(Track.Source.Microphone);
  const micTrack = resolveSttMicTrack({ micEnabled, track: micPub?.track?.mediaStreamTrack });

  useStt({
    roomName: roomName ?? '',
    micTrack,
    userName,
    participantId: identity,
    isModerator,
    enabled: baseEnabled,
  });

  // --- 공유화면 오디오: 강사가 화면공유 + 오디오 트랙을 publish 중일 때 별도 화자로 송신 ---
  const screenShareOn = localParticipant?.isScreenShareEnabled ?? false;
  const screenAudioPub = localParticipant?.getTrackPublication(Track.Source.ScreenShareAudio);
  const screenAudioTrack = screenShareOn ? (screenAudioPub?.track?.mediaStreamTrack ?? null) : null;

  useStt({
    roomName: roomName ?? '',
    micTrack: screenAudioTrack,
    userName: `${userName} (화면공유)`,
    participantId: sttScreenParticipantId(identity),
    isModerator: true, // 화면공유는 강사 콘텐츠
    enabled: baseEnabled && isModerator,
  });

  return null;
}
