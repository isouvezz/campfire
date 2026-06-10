'use client';

import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useParticipants,
  useTracks,
  type TrackReference,
} from '@livekit/components-react';
import { Track } from 'livekit-client';
import '@livekit/components-styles';
import { RoomCameraSync } from '@/features/camera/components/RoomCameraSync';
import { useLocalFaceDetection } from '@/features/camera/hooks/useLocalFaceDetection';
import { getMediaSettings } from '@/lib/media-settings';
import { ParticipantStateMonitor, ParticipantPresenceMonitor, ConnectionStateMonitor } from './VoiceMonitors';
import { VoiceFocusLayout } from './VoiceFocusLayout';
import { pickFocusedScreenShare } from './_lib';
import { VoiceTile } from './VoiceTile';
import { VoiceControlBar } from './VoiceControlBar';
import { VoicePiPView } from './VoicePiPView';
import { VideoDocPiP } from '../../video/components/VideoDocPiP';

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

  // 화면공유 트랙 — 포커스 분기 판단.
  const shareTracks = useTracks(
    [{ source: Track.Source.ScreenShare, withPlaceholder: false }],
    { onlySubscribed: true },
  ) as TrackReference[];
  const sids = shareTracks.map((t) => t.publication?.trackSid ?? t.participant.identity);
  const sidKey = sids.join(',');

  // 개인별 공유 보기 상태(새 공유 시 자동 표시). 시청자는 공유 화면을 임의로 닫을 수 없고(TASK-6195),
  // 호스트가 공유를 중지하면 트랙이 사라져(sids 비워짐) 자동으로 그리드로 복귀한다. 종료 권한은 호스트만.
  const [viewingSid, setViewingSid] = useState<string | null>(null);
  const selectShare = useCallback((sid: string) => { setViewingSid(sid); }, []);

  const viewing = viewingSid && sids.includes(viewingSid) ? viewingSid : null;

  // 자동 선택: 공유가 있고 아직 안 보고 있으면 최신 공유를 자동 표시.
  useEffect(() => {
    if (sids.length === 0) return;
    if (viewing) return;
    const next = pickFocusedScreenShare(sids, viewingSid);
    if (next) setViewingSid(next);
  }, [sidKey, viewing, viewingSid]);

  // 모바일 바가 공유 시작을 감지해 카메라 시트를 자동으로 열고 배지를 표시하도록 신호.
  // (#vc-grid-slot이 없어도 — 모바일 시트가 닫혀 있어도 — 이 hook은 돌아 신호가 발생한다.)
  // 늦게 마운트한 구독자(채널 이동 후 복귀한 VoiceMobileBar)가 'voice-share-request'로
  // 현재 상태를 물으면 즉시 재통지 — 전이만 emit해서 생기던 stale 라벨 방지.
  const shareActive = sids.length > 0;
  useEffect(() => {
    const emit = () => window.dispatchEvent(new CustomEvent('voice-share-active', { detail: { active: shareActive } }));
    emit();
    window.addEventListener('voice-share-request', emit);
    return () => window.removeEventListener('voice-share-request', emit);
  }, [shareActive]);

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

  const focusedShare = viewing
    ? shareTracks.find((t) => (t.publication?.trackSid ?? t.participant.identity) === viewing) ?? null
    : null;

  // 포커스 모드: 공유를 보고 있으면 큰 타일 + 카메라 썸네일 스트립.
  if (focusedShare) {
    const otherShares = shareTracks.filter((t) => t !== focusedShare);
    return createPortal(
      <VoiceFocusLayout
        focusedShare={focusedShare}
        otherShares={otherShares}
        participants={participants}
        onSelectShare={selectShare}
      />,
      slot,
    );
  }

  // 그리드 모드(기존).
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
 * 모바일·데스크톱 모두 드래그·리사이즈 플로팅 미니 영상(VoicePiPView, document.body로 portal) — 카메라 PiP와 동일.
 * (이전엔 모바일에서 통화 바(MobileCallBar)로 분기했으나, 플로팅 PiP로 통일.)
 */
function VoicePipHost({ onMaximize, onLeave }: { onMaximize?: () => void; onLeave?: () => void }) {
  return <VoicePiPView onMaximize={() => onMaximize?.()} onClose={() => onLeave?.()} />;
}

export function VoiceRoom({ token, serverUrl, onLeave, showPip, onPipMaximize, onPipLeave, captureClassId }: VoiceRoomProps) {
  // showRecording / classId는 자동 녹화 도입(spec 2026-05-06-auto-recording) 이후
  // 음성 채널 미녹화 정책이라 내부에서 사용하지 않는다. 시그너처는 호출 site
  // 호환성을 위해 VoiceRoomProps에 그대로 유지.

  const ms = getMediaSettings();

  // 화상채널도 강의처럼 카메라 ON 시 얼굴 기반 온라인/자리비움(camera OFF면 활동기준으로 위임).
  // RoomCameraSync가 채우는 captureStream 단일 소스로 검출 — VoiceRoom이 상주 호스트라
  // full 그리드·PiP 두 모드를 이 reporter 하나가 공통 커버한다.
  // (채팅 탭일 땐 CameraPiP도 마운트되지만 isInRoom=true라 video 없이 status='loading' →
  //  facePresent=null만 1회 쓰므로, 매 틱 true/false를 쓰는 이 reporter가 항상 우선한다.)
  useLocalFaceDetection();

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
      {/* Document PiP(TASK-6190) — 화상 채널도 탭 전환 시 OS 레벨 PiP 자동 노출. 미지원 시 no-op. */}
      <VideoDocPiP onLeave={onLeave} />
      <VoiceParticipants />
      <VoiceControlBar onLeave={onLeave} />
      {showPip && <VoicePipHost onMaximize={onPipMaximize} onLeave={onPipLeave} />}
      <RoomAudioRenderer />
      <ParticipantPresenceMonitor />
      <ParticipantStateMonitor />
      <ConnectionStateMonitor />
    </LiveKitRoom>
  );
}
