'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useParticipants,
} from '@livekit/components-react';
import '@livekit/components-styles';
import { RoomCameraSync } from '@/features/camera/components/RoomCameraSync';
import { getMediaSettings } from '@/lib/media-settings';
import { ParticipantStateMonitor, ParticipantPresenceMonitor, ConnectionStateMonitor } from './VoiceMonitors';
import { ScreenShareStage, ScreenShareSelector } from './ScreenShareStage';
import { VoiceTile } from './VoiceTile';
import { VoiceControlBar } from './VoiceControlBar';
import { VoicePiPView } from './VoicePiPView';
import { MobileCallBar } from '@/features/call/MobileCallBar';
import { useIsDesktop } from '@/lib/use-media-query';

export type { VoiceParticipantState } from './_lib';

interface VoiceRoomProps {
  token: string;
  serverUrl: string;
  onLeave: () => void;
  showRecording?: boolean;
  classId?: string;
  /** 자동 캡쳐 귀속용 — 이 음성 채널의 실제 클래스. 화상채널을 켠 채 다른 클래스를 봐도 캡쳐가
   *  쿠키(보던 클래스)가 아니라 이 클래스로 귀속되게 한다. (보통 activeChannelClassId) */
  captureClassId?: string;
  /** 활성 음성 채널이 아닌 곳을 보고 있을 때 미니 PiP/모바일 통화바를 띄운다. */
  showPip?: boolean;
  /** PiP 최대화(활성 음성 채널로 이동). */
  onPipMaximize?: () => void;
  /** PiP/통화바 퇴장. */
  onPipLeave?: () => void;
  /** PiP/모바일 통화바에 표시할 채널명. */
  channelName?: string;
}

function VoiceParticipants() {
  const participants = useParticipants();
  const pathname = usePathname();
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  // 화상 채널 뷰가 마운트/리마운트되면 슬롯 노드가 새로 생긴다(VoiceControlBar와 동일 패턴).
  // 모바일 바텀시트는 라우트 변경과 무관하게 슬롯을 열고 닫으므로, 'vc-grid-slot-changed'
  // 이벤트로도 재탐색해 시트가 열릴 때 그리드 portal이 슬롯을 다시 잡도록 한다.
  useEffect(() => {
    const find = () => setSlot(document.getElementById('vc-grid-slot'));
    find();
    // 방어적 재시도 — 슬롯이 같은 커밋에 마운트되면 불필요하나 안전망.
    const t = setTimeout(find, 0); // 슬롯이 다음 틱에 생기는 경우 대비 1회 재시도
    window.addEventListener('vc-grid-slot-changed', find);
    return () => {
      clearTimeout(t);
      window.removeEventListener('vc-grid-slot-changed', find);
    };
  }, [pathname]);

  if (!slot) return null;

  const n = participants.length;
  const cols = n <= 1 ? 'grid-cols-1' : n <= 4 ? 'grid-cols-2' : n <= 9 ? 'grid-cols-3' : 'grid-cols-4';

  return createPortal(
    <div className="flex h-full flex-col">
      <div className="flex-1 overflow-y-auto p-3">
        <div className={`grid gap-2 ${cols}`}>
          {participants.map((p) => (
            <VoiceTile key={p.identity} participant={p} />
          ))}
        </div>
        {participants.length <= 1 && (
          <p className="mt-3 text-center text-xs text-zinc-500">아직 아무도 없어요</p>
        )}
      </div>
    </div>,
    slot,
  );
}


/**
 * 활성 음성 채널이 아닌 화면을 볼 때의 PiP 호스트.
 * 데스크톱은 드래그·리사이즈 미니 영상(VoicePiPView, document.body로 portal),
 * 모바일은 채팅 헤더 아래 통화 바(MobileCallBar, #mobile-callbar-slot로 portal).
 * 두 컴포넌트 모두 portal로 부모(hidden 호스트)를 벗어나므로 CSS hidden 대신 JS 미디어쿼리로 분기한다.
 */
function VoicePipHost({ channelName, onMaximize, onLeave }: { channelName: string; onMaximize?: () => void; onLeave?: () => void }) {
  const isDesktop = useIsDesktop();
  return isDesktop ? (
    <VoicePiPView onMaximize={() => onMaximize?.()} onClose={() => onLeave?.()} />
  ) : (
    <MobileCallBar
      channelName={channelName}
      variant="voice"
      onLeave={() => onLeave?.()}
      onExpand={() => onMaximize?.()}
      floating
    />
  );
}

export function VoiceRoom({ token, serverUrl, onLeave, showPip, onPipMaximize, onPipLeave, channelName, captureClassId }: VoiceRoomProps) {
  // showRecording / classId는 자동 녹화 도입(spec 2026-05-06-auto-recording) 이후
  // 음성 채널 미녹화 정책이라 내부에서 사용하지 않는다. 시그너처는 호출 site
  // 호환성을 위해 VoiceRoomProps에 그대로 유지.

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
      <RoomCameraSync classId={captureClassId} />
      <ScreenShareSelector viewingSid={viewingSid} onSelect={selectShare} />
      <VoiceParticipants />
      <VoiceControlBar onLeave={onLeave} />
      <ScreenShareStage viewingSid={viewingSid} onSelect={selectShare} onClose={closeShare} userClosedRef={userClosedRef} />
      {showPip && <VoicePipHost channelName={channelName ?? ''} onMaximize={onPipMaximize} onLeave={onPipLeave} />}
      <RoomAudioRenderer />
      <ParticipantPresenceMonitor />
      <ParticipantStateMonitor />
      <ConnectionStateMonitor />
    </LiveKitRoom>
  );
}
