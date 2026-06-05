'use client';

import { useCallback, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useParticipants,
} from '@livekit/components-react';
import '@livekit/components-styles';
import { MobileCallBar } from '@/features/call/MobileCallBar';
import { RoomCameraSync } from '@/features/camera/components/RoomCameraSync';
import { getMediaSettings } from '@/lib/media-settings';
import { ParticipantStateMonitor, ParticipantPresenceMonitor, ConnectionStateMonitor } from './VoiceMonitors';
import { ScreenShareStage, ScreenShareSelector } from './ScreenShareStage';
import { VoiceTile } from './VoiceTile';
import { VoiceControlBar } from './VoiceControlBar';

export type { VoiceParticipantState } from './_lib';

interface VoiceRoomProps {
  token: string;
  serverUrl: string;
  channelName: string;
  onLeave: () => void;
  showRecording?: boolean;
  classId?: string;
}

function VoiceParticipants() {
  const participants = useParticipants();
  return (
    <div className="flex-1 overflow-y-auto p-2">
      <div className="grid grid-cols-1 gap-2">
        {participants.map((p) => (
          <VoiceTile key={p.identity} participant={p} />
        ))}
      </div>
      {participants.length <= 1 && (
        <p className="mt-3 text-center text-xs text-zinc-500">아직 아무도 없어요</p>
      )}
    </div>
  );
}


export function VoiceRoom({ token, serverUrl, channelName, onLeave, classId }: VoiceRoomProps) {
  // showRecording는 자동 녹화 도입(spec 2026-05-06-auto-recording) 이후
  // 음성 채널 미녹화 정책이라 내부에서 사용하지 않는다. 시그너처는 호출 site
  // 호환성을 위해 VoiceRoomProps에 그대로 유지.
  const router = useRouter();

  // 화면공유 보기 상태 — 개인별 로컬. null이면 스테이지 숨김(채팅 풀).
  // 선택(목록/썸네일)·닫기(스테이지 X)를 ScreenShareSelector·ScreenShareStage가 공유.
  const [viewingSid, setViewingSid] = useState<string | null>(null);
  const userClosedRef = useRef(false);
  const selectShare = useCallback((sid: string) => { userClosedRef.current = false; setViewingSid(sid); }, []);
  const closeShare = useCallback(() => { userClosedRef.current = true; setViewingSid(null); }, []);

  const ms = getMediaSettings();

  return (
    <LiveKitRoom
      token={token}
      serverUrl={serverUrl}
      connect={true}
      onDisconnected={onLeave}
      options={{
        // AGC는 노트북 화이트 노이즈 원인이라 사용자 설정 default OFF (MediaSettings에서 켤 수 있음).
        // videoInputId·audioInputId: 채팅 PiP에서 미리 고른 장치를 입장 시 capture 기본 장치로 적용.
        videoCaptureDefaults: ms.videoInputId ? { deviceId: ms.videoInputId } : undefined,
        audioCaptureDefaults: {
          ...(ms.audioInputId ? { deviceId: ms.audioInputId } : {}),
          autoGainControl: ms.autoGainControl,
          echoCancellation: true,
          noiseSuppression: true,
        },
      }}
      data-lk-theme="default"
      audio={false}
      video={false}
      className="flex h-full flex-col"
    >
      <RoomCameraSync />
      <ScreenShareSelector viewingSid={viewingSid} onSelect={selectShare} />
      <VoiceParticipants />
      <VoiceControlBar onLeave={onLeave} />
      <MobileCallBar
        channelName={channelName}
        variant="voice"
        onLeave={onLeave}
        onExpand={() => { if (classId) router.push(`/c/${classId}/video`); }}
      />
      <ScreenShareStage viewingSid={viewingSid} onSelect={selectShare} onClose={closeShare} userClosedRef={userClosedRef} />
      <RoomAudioRenderer />
      <ParticipantPresenceMonitor />
      <ParticipantStateMonitor />
      <ConnectionStateMonitor />
    </LiveKitRoom>
  );
}
