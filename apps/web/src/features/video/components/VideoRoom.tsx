'use client';

import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { PortalPopover } from '@/components/ui/PortalPopover';
import { safeSessionStorage } from '@/lib/storage';
import {
  LiveKitRoom,
  ParticipantTile,
  ParticipantContextIfNeeded,
  RoomAudioRenderer,
  VideoTrack,
  useTracks,
  useLocalParticipant,
  useParticipants,
  useParticipantAttribute,
  useMaybeTrackRefContext,
  useSpeakingParticipants,
  useConnectionState,
  useConnectionQualityIndicator,
  useRoomContext,
  useDataChannel,
  type TrackReferenceOrPlaceholder,
} from '@livekit/components-react';
import { Track, ConnectionQuality, ParticipantEvent, RoomEvent, DisconnectReason, type Participant } from 'livekit-client';
import type { DisconnectReason as UseLiveKitDisconnectReason } from '../hooks/useLiveKit';
import { Maximize2, X, Mic, MicOff, Video as VideoIcon, VideoOff, MonitorUp, MonitorOff, PhoneOff, Hand, History, Settings, Users, UserX, LayoutGrid, Focus, Wifi, WifiOff, MoreHorizontal, Bell, Power, MessageSquare } from 'lucide-react';
import { DeviceDropdown } from '@/features/livekit/components/DeviceDropdown';
import type { LocalAudioTrack } from 'livekit-client';
import '@livekit/components-styles';
import { clientLog } from '@/lib/client-logger';
import { isDesktop, setCallActive } from '@/lib/desktop-bridge';
import { useToast } from '@/components/ui/Toast';
import { useSocket } from '@/features/chat/hooks/useSocket';
import { MediaSettingsModal } from '@/components/ui/MediaSettingsModal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { RoomCameraSync } from '@/features/camera/components/RoomCameraSync';
import { PermissionErrorOverlay } from '@/features/camera/components/PermissionErrorOverlay';
import { FaceOverlay } from '@/features/camera/components/FaceOverlay';
import { useLocalFaceDetection } from '@/features/camera/hooks/useLocalFaceDetection';
import { LocalFaceContext } from '@/features/camera/face-overlay-context';
import { useCameraStore } from '@/features/camera/store';
import { ParticipantsPanel } from './ParticipantsPanel';
import { LectureAttendanceModal } from './LectureAttendanceModal';
import { FocusedAside } from './FocusedAside';
import { SttBridge } from './SttBridge';
import { VideoDocPiP } from './VideoDocPiP';
import { ReactionLayer, ReactionPicker } from './Reactions';
import { useParticipantEvents } from '../hooks/useParticipantEvents';
import {
  applyNoiseSuppression,
  getMediaSettings,
  getPipPosition,
  getPipWidth,
  saveMediaSettings,
  savePipPosition,
  savePipWidth,
  type PipPosition,
  type VideoLayout,
} from '@/lib/media-settings';
import {
  clampPipPosition,
  clampPipWidth,
  encodeReactionPayload,
  exceedsDragThreshold,
  getConnectionBannerInfo,
  getGridPageMetrics,
  getMediaPermissionMessageFromError,
  getMediaPermissionMessageFromFailure,
  getPipDefaultPosition,
  getReactionSenderName,
  handRaisedAt,
  isHandRaised,
  isPinnedTrackMatch,
  isVisibleScreenShareTrack,
  pipDefaultWidth,
  REACTION_EMOJIS,
  REACTION_EVENT,
  REACTION_LOCAL_SENDER_FALLBACK,
  REACTION_TOPIC,
  shouldShowViewerBanner,
} from './_lib';

interface VideoRoomProps {
  token: string;
  serverUrl: string;
  mode: 'full' | 'pip';
  onDisconnect: (reason?: UseLiveKitDisconnectReason) => void;
  onToggleMode?: () => void;
  showRecording?: boolean;
  canViewAttendance?: boolean;
  /** 강의 모더레이터(역할 기준) — 녹화 활성화 여부와 무관하게 수강생 호출 가능. */
  canCallAbsent?: boolean;
  classId?: string;
  roomName?: string;
  /** pip 모바일 콜바에 표시할 채널/클래스 이름. */
  channelName?: string;
  /** publisher: 카메라/마이크 송출 가능 (1 device 제약). viewer: 시청 전용 (무제한 device). */
  lectureMode?: 'publisher' | 'viewer';
  /** viewer가 publisher 모드로 전환 요청 — 기존 publisher device 강제 disconnect됨. */
  onSwitchToPublisher?: () => void;
  /** 참가자 프로필 팝업의 DM 보내기 — 채팅과 동일한 DM 이동 로직(AppShell 주입). */
  onNavigateDm?: (targetUserId: string) => void;
  /** STT — 클래스 녹화(STT) 활성 여부. 강사·학생 무관 전원에게 전달(역할로 마스킹하지 않음).
   *  SttBridge mount 조건이며, 실제 WS 연결은 마이크 ON일 때만. docs/stt-multi-speaker.md §4. */
  recordingActive?: boolean;
  /** STT — 로컬 사용자가 강의 모더레이터(강사류)인지. Daglo config의 is_moderator 태깅용. */
  isModerator?: boolean;
  /** 강의 열기 시 선택된 AI 요약 활성화 여부 — false이면 STT 비활성(recordingActive 무력화). 기본 true. */
  aiSummaryEnabled?: boolean;
  /** VideoPanel에서 관리하는 채팅 패널 열림 상태. */
  chatOpen?: boolean;
  /** 채팅 패널 토글 — VideoPanel이 주입; FullRoomBody 컨트롤바로 전달. */
  onToggleChat?: () => void;
  /** 채팅 패널 닫기 — VideoPanel이 주입; 참가자 패널 열림 시 상호 배제. */
  onCloseChat?: () => void;
}


// 화면공유 picker 취소(getDisplayMedia)는 NotAllowedError로 reject돼 카메라/마이크 권한
// 거부와 에러명이 동일하다. 화면공유 토글 직후 잠깐 이 플래그를 세워, 그 사이 들어온 미디어
// 에러는 "카메라·마이크 권한 필요" 모달로 띄우지 않는다(화면공유 취소를 권한 오류로 오인 방지).
let screenShareToggleInFlight = false;

function isVisibleScreenShare(t: TrackReferenceOrPlaceholder): boolean {
  return isVisibleScreenShareTrack(t, Track.Source.ScreenShare);
}

/** 사용자가 큰 화면으로 고정한 트랙. identity + source 쌍으로 동일인의 카메라/화면공유를 구분. */
type PinnedTrack = { identity: string; source: Track.Source } | null;

function isPinnedTrack(pinned: PinnedTrack, t: TrackReferenceOrPlaceholder): boolean {
  return isPinnedTrackMatch(pinned, { identity: t.participant.identity, source: t.source });
}

/** 그리드 타일 좌상단 손 들기 배지 — ParticipantContext 안에서 동작 */
function HandRaisedBadge({ compact }: { compact?: boolean }) {
  const value = useParticipantAttribute('handRaised');
  if (!isHandRaised(value)) return null;
  if (compact) {
    return (
      <div className="absolute left-1 top-1 z-20 flex h-5 w-5 items-center justify-center rounded-full bg-amber-400/95 shadow ring-1 ring-amber-300/40">
        <Hand size={10} className="animate-pulse text-zinc-900" />
      </div>
    );
  }
  return (
    <div className="absolute left-2 top-2 z-20 flex items-center gap-1 rounded-full bg-amber-400/95 px-2 py-0.5 text-[11px] font-semibold text-zinc-900 shadow-lg ring-2 ring-amber-300/40">
      <Hand size={11} className="animate-pulse" />
      손 들기
    </div>
  );
}

/** 화면공유 더블클릭 시 video 엘리먼트(없으면 div)를 브라우저 fullscreen으로 전환.
 *  이미 fullscreen이면 exit. 비동기 fail은 silently ignore (browser 제약 시 사용자 다음 액션 가능). */
async function toggleScreenShareFullscreen(container: HTMLElement | null): Promise<void> {
  if (!container) return;
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    const target = container.querySelector('video') ?? container;
    if (target.requestFullscreen) {
      await target.requestFullscreen();
    }
  } catch (err) {
    console.warn('[fullscreen] toggle failed', err);
  }
}

/** 주 포인터가 coarse(터치)인 기기 여부 — 모바일 앱·태블릿 등 물리 키보드가 없는 경우.
 *  네이티브 풀스크린 해제는 ESC/더블클릭에 의존하는데 이런 기기엔 ESC가 없어 빠져나올 수
 *  없으므로 포커스 해제로 대체한다. (pointer: coarse)만 보고 maxTouchPoints는 쓰지 않는다 —
 *  터치 노트북(마우스+키보드)은 ESC로 해제 가능하므로 기존 풀스크린 동작을 유지해야 한다. */
function isCoarsePointerDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
}

/** ParticipantTile + 손 들기 오버레이 + 상태 칩.
 *  한 참가자가 카메라+화면공유를 동시에 publish하면 두 타일이 그려지므로,
 *  배지는 카메라 트랙에만 표시해 중복을 피한다.
 *  compact 모드(조감 7×7 등 작은 타일)는 오버레이 사이즈 축소.
 *  더블클릭 동작:
 *  - 카메라: pin 토글 (작게 ↔ focus)
 *  - 화면공유 작게(carousel): pin (focus로 승격)
 *  - 화면공유 focus(크게): 브라우저 fullscreen */
function ParticipantTileWithBadge(props: {
  trackRef?: TrackReferenceOrPlaceholder;
  compact?: boolean;
  isPinned?: boolean;
  onTogglePin?: () => void;
  faceVariant?: 'full' | 'dot';
  /** 포커스(크게)된 메인 타일에만 주입 — 터치 기기에서 더블클릭 시 네이티브 풀스크린 대신 포커스 해제. */
  onExitFocus?: () => void;
}) {
  const ctxRef = useMaybeTrackRefContext();
  const trackRef = props.trackRef ?? ctxRef;
  const { compact, isPinned, onTogglePin, faceVariant, onExitFocus, ...tileProps } = props;
  const localFace = useContext(LocalFaceContext);
  const isCameraTile = trackRef?.source === Track.Source.Camera;
  const isScreenShareTile = trackRef?.source === Track.Source.ScreenShare;
  const canPin = !compact && !!trackRef && !!onTogglePin;
  const tileRef = useRef<HTMLDivElement>(null);

  // compact 모드(작은 그리드/조감)는 더블클릭 비활성.
  const dblClickEnabled = !compact && (isScreenShareTile || canPin);
  const handleDoubleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    // 포커스된 큰 화면(onExitFocus 주입됨)을 터치 기기에서 더블클릭: 네이티브 풀스크린(ESC 의존)
    // 대신 포커스 해제(작게)로 동작 — 모바일에서 확대 후 빠져나오지 못하던 문제 방지.
    if (onExitFocus && isCoarsePointerDevice()) {
      onExitFocus();
      return;
    }
    // 화면공유: 작게 표시(focus 아님) 상태면 pin으로 focus 승격, 이미 focus면 fullscreen.
    if (isScreenShareTile) {
      if (!isPinned && onTogglePin) {
        onTogglePin();
      } else {
        void toggleScreenShareFullscreen(tileRef.current);
      }
      return;
    }
    if (canPin && onTogglePin) {
      onTogglePin();
    }
  };
  const tooltip = compact
    ? undefined
    : isScreenShareTile
      ? (isPinned ? '더블클릭하여 전체화면 (ESC로 해제)' : '더블클릭하여 큰 화면으로 보기')
      : canPin
        ? (isPinned ? '더블클릭하여 큰 화면 해제 (ESC)' : '더블클릭하여 큰 화면으로 보기')
        : undefined;

  // ParticipantTile이 자체적으로 16:9 비율을 강제하므로 grid cell을 가득 채우려면 !h-full 필수
  return (
    <ParticipantContextIfNeeded participant={trackRef?.participant}>
      <div
        ref={tileRef}
        className={`group/tile relative h-full w-full rounded-md transition-shadow ${compact ? 'lk-tile-compact' : ''} ${dblClickEnabled ? 'cursor-pointer' : ''} ${
          isScreenShareTile ? '[&_.lk-participant-metadata]:hidden' : ''
        } ${
          // 본인 카메라 타일만 셀카처럼 좌우반전(표시용). 상대·화면공유는 미러 안 함.
          isCameraTile && trackRef?.participant?.isLocal ? '[&_video]:-scale-x-100' : ''
        }`}
        onDoubleClick={dblClickEnabled ? handleDoubleClick : undefined}
        title={tooltip}
      >
        <ParticipantTile {...tileProps} className="!h-full !w-full overflow-hidden rounded-md" />
        {isPinned && (
          // 핀/포커스 하이라이트 — ring을 박스 바깥이 아닌 안쪽(inset) 오버레이로 그려
          // 상위 overflow-hidden 컨테이너에 좌우가 잘리지 않게 한다(전 뷰 4면 온전히 표시).
          <div className="pointer-events-none absolute inset-0 z-30 rounded-md ring-2 ring-inset ring-orange-500/70" />
        )}
        {isCameraTile && trackRef?.participant && (
          <>
            <HandRaisedBadge compact={compact} />
            <ParticipantStatusOverlay participant={trackRef.participant} compact={compact} />
            {trackRef.participant.isLocal && localFace && (
              // 본인 카메라 타일 비디오는 미러라 박스도 미러 정렬 필요.
              <FaceOverlay state={localFace} variant={faceVariant ?? 'dot'} mirrored />
            )}
          </>
        )}
        {isScreenShareTile && trackRef?.participant && (
          <div className="pointer-events-none absolute bottom-2 left-2 z-20 rounded bg-black/55 px-1.5 py-0.5 text-xs text-white">
            {(trackRef.participant.name || trackRef.participant.identity)}님의 화면
          </div>
        )}
      </div>
    </ParticipantContextIfNeeded>
  );
}

/** 타일 우상단 상태 칩 + 카메라 ON인데 영상 수신 안 될 때 안내 오버레이 */
function ParticipantStatusOverlay({ participant, compact }: { participant: Participant; compact?: boolean }) {
  const [, setTick] = useState(0);
  const { quality } = useConnectionQualityIndicator({ participant });

  // mic/cam/track 상태 변화에 React 리렌더 트리거
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    participant
      .on(ParticipantEvent.TrackMuted, bump)
      .on(ParticipantEvent.TrackUnmuted, bump)
      .on(ParticipantEvent.LocalTrackPublished, bump)
      .on(ParticipantEvent.LocalTrackUnpublished, bump)
      .on(ParticipantEvent.TrackSubscribed, bump)
      .on(ParticipantEvent.TrackUnsubscribed, bump)
      .on(ParticipantEvent.TrackStreamStateChanged, bump);
    return () => {
      participant
        .off(ParticipantEvent.TrackMuted, bump)
        .off(ParticipantEvent.TrackUnmuted, bump)
        .off(ParticipantEvent.LocalTrackPublished, bump)
        .off(ParticipantEvent.LocalTrackUnpublished, bump)
        .off(ParticipantEvent.TrackSubscribed, bump)
        .off(ParticipantEvent.TrackUnsubscribed, bump)
        .off(ParticipantEvent.TrackStreamStateChanged, bump);
    };
  }, [participant]);

  const camOn = participant.isCameraEnabled;
  const micOn = participant.isMicrophoneEnabled;
  const camPub = participant.getTrackPublication(Track.Source.Camera);

  // 카메라가 켜져 있는데 영상이 실제로 도달하지 않는 경우:
  //   - 원격 참가자: subscribed 안 됐거나 streamState가 paused
  //   - 로컬: 자기 트랙은 항상 active이므로 해당 없음
  const remoteVideoStuck = !participant.isLocal
    && camOn
    && (!camPub?.isSubscribed || camPub?.track?.streamState === 'paused');

  // 연결 끊김(Lost)도 영상 끊김의 한 원인 — 별도 메시지로
  const connectionLost = quality === ConnectionQuality.Lost;
  const showVideoStuckOverlay = remoteVideoStuck || (connectionLost && camOn);

  return (
    <>
      {showVideoStuckOverlay && (
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-1 bg-black/75 backdrop-blur-sm">
          <WifiOff size={28} className="text-amber-400" />
          <div className="text-xs font-medium text-amber-200">연결 상태 불량</div>
          <div className="text-[10px] text-zinc-300">영상이 일시적으로 수신되지 않습니다</div>
        </div>
      )}

      {/* 우상단 상태 영역 — compact 모드는 작게, 일반은 큼직하게 */}
      <div
        className={`pointer-events-none absolute z-20 flex items-center rounded-md bg-black/65 shadow backdrop-blur-sm ${
          compact ? 'right-1 top-1 gap-1 px-1 py-0.5' : 'right-2 top-2 gap-2 px-2 py-1'
        }`}
      >
        {micOn ? (
          <Mic size={compact ? 10 : 16} className="text-white" aria-label="마이크 켜짐" />
        ) : (
          <MicOff size={compact ? 10 : 16} className="text-red-400" aria-label="음소거" />
        )}
        {camOn ? (
          <VideoIcon size={compact ? 10 : 16} className="text-white" aria-label="카메라 켜짐" />
        ) : (
          <VideoOff size={compact ? 10 : 16} className="text-zinc-500" aria-label="카메라 꺼짐" />
        )}
        <ConnectionDot quality={quality} compact={compact} />
      </div>
    </>
  );
}

function ConnectionDot({ quality, compact }: { quality: ConnectionQuality; compact?: boolean }) {
  const size = compact ? 10 : 16;
  if (quality === ConnectionQuality.Excellent) {
    return <Wifi size={size} className="text-emerald-400" aria-label="연결 우수" />;
  }
  if (quality === ConnectionQuality.Good) {
    return <Wifi size={size} className="text-zinc-300" aria-label="연결 양호" />;
  }
  if (quality === ConnectionQuality.Poor) {
    return <Wifi size={size} className="text-amber-400" aria-label="연결 불안정" />;
  }
  if (quality === ConnectionQuality.Lost) {
    return <WifiOff size={size} className="text-red-400" aria-label="연결 끊김" />;
  }
  return null;
}

// RaisedHandsPanel은 AttributesChanged만 필요 — module-level 상수로 reference stable 유지
const RAISED_HANDS_EVENTS: readonly ParticipantEvent[] = [ParticipantEvent.AttributesChanged];

/** 강사·관리자만 보이는 "손 든 사람" 목록 패널 — 손 든 순서대로 표시 */
function RaisedHandsPanel() {
  const room = useRoomContext();
  const participants = useParticipants();

  // attributes 변경 시 re-render — registry 패턴 hook으로 listener 누수 차단.
  useParticipantEvents({ events: RAISED_HANDS_EVENTS });

  // room-level 사고 push (트러블슈팅용 — PR γ)
  useEffect(() => {
    const onDisconnected = (reason?: unknown) => {
      clientLog.error('video', 'room disconnected', { reason: String(reason ?? 'unknown'), roomName: room.name });
    };
    const onMediaError = (e: unknown) => {
      const err = e as { name?: string; message?: string };
      clientLog.error('media', 'media device error', { name: err?.name, message: err?.message });
    };
    // 본인의 connection quality 변화만 push (다른 참가자 quality는 노이즈).
    // dedupe 5초가 client-logger에 있어 transient flap은 자동 drop.
    const onQualityChanged = (quality: ConnectionQuality, participant: Participant) => {
      if (participant !== room.localParticipant) return;
      if (quality === ConnectionQuality.Poor) {
        clientLog.warn('video', 'connection quality poor', { roomName: room.name });
      } else if (quality === ConnectionQuality.Excellent || quality === ConnectionQuality.Good) {
        clientLog.info('video', 'connection quality recovered', { roomName: room.name, quality: String(quality) });
      }
    };
    room.on(RoomEvent.Disconnected, onDisconnected);
    room.on(RoomEvent.MediaDevicesError, onMediaError);
    room.on(RoomEvent.ConnectionQualityChanged, onQualityChanged);

    return () => {
      room.off(RoomEvent.Disconnected, onDisconnected);
      room.off(RoomEvent.MediaDevicesError, onMediaError);
      room.off(RoomEvent.ConnectionQualityChanged, onQualityChanged);
    };
  }, [room]);

  const raised = participants
    .filter((p) => isHandRaised(p.attributes?.['handRaised']))
    .sort((a, b) => handRaisedAt(a.attributes?.['handRaised']) - handRaisedAt(b.attributes?.['handRaised']));

  if (raised.length === 0) return null;

  return (
    <div className="absolute right-3 top-3 w-44 max-h-32 sm:left-auto sm:max-h-none sm:w-56 sm:max-w-[80vw] z-30 rounded-lg border border-amber-400/40 bg-popover/95 shadow-xl backdrop-blur-sm overflow-hidden">
      <div className="flex items-center gap-1.5 border-b border-amber-400/20 px-3 py-2 text-[12px] font-semibold text-amber-300">
        <Hand size={13} className="animate-pulse" />
        손 든 참가자 ({raised.length})
      </div>
      <ol className="max-h-64 overflow-y-auto py-1">
        {raised.map((p, i) => (
          <li key={p.identity} className="flex items-center gap-2 px-3 py-1.5 text-[12px] text-foreground-bright">
            <span className="w-4 text-center text-[10px] text-subtle-foreground">{i + 1}</span>
            <span className="truncate">{p.name || p.identity}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** 풀모드 룸 본문 — 그리드 + 우측 참가자 패널(토글) + 컨트롤바 */
/**
 * viewer 모드 banner — "다른 디바이스에서 카메라 사용 중" 안내 + publisher 전환 버튼.
 * 본인 publisher device가 활성일 때(자동 viewer 또는 명시 viewer) 노출.
 */
function ViewerBanner({ onSwitchToPublisher }: { onSwitchToPublisher?: () => void }) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  function handleSwitch() {
    if (!onSwitchToPublisher) return;
    setConfirmOpen(true);
  }

  return (
    <>
      {confirmOpen && (
        <ConfirmDialog
          message="다른 디바이스의 카메라 연결이 끊기고, 이 디바이스에서 카메라를 켤 수 있게 됩니다. 전환할까요?"
          confirmLabel="이 디바이스로 전환"
          onConfirm={() => { setConfirmOpen(false); onSwitchToPublisher?.(); }}
          onCancel={() => setConfirmOpen(false)}
        />
      )}
      <div className="flex items-center justify-between gap-3 border-b border-control/60 bg-surface-panel/80 px-4 py-2 text-[12px] text-hover-foreground">
        <span className="flex items-center gap-1.5">
          <span aria-hidden>📱</span>
          <span>다른 디바이스에서 카메라 사용 중 · 시청 전용 모드</span>
        </span>
        {onSwitchToPublisher && (
          <button
            type="button"
            onClick={handleSwitch}
            className="rounded-md bg-orange-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-orange-500"
          >
            카메라 모드로 전환
          </button>
        )}
      </div>
    </>
  );
}

function FullRoomBody({
  onDisconnect,
  showRecording,
  canViewAttendance,
  canCallAbsent,
  classId,
  roomName,
  permissionError,
  onClearPermissionError,
  lectureMode,
  onSwitchToPublisher,
  onNavigateDm,
  chatOpen,
  onToggleChat,
  onCloseChat,
}: {
  onDisconnect: (reason?: UseLiveKitDisconnectReason) => void;
  showRecording?: boolean;
  canViewAttendance?: boolean;
  canCallAbsent?: boolean;
  classId?: string;
  roomName?: string;
  permissionError: string | null;
  onClearPermissionError: () => void;
  lectureMode: 'publisher' | 'viewer';
  onSwitchToPublisher?: () => void;
  onNavigateDm?: (targetUserId: string) => void;
  chatOpen?: boolean;
  onToggleChat?: () => void;
  onCloseChat?: () => void;
}) {
  const localFace = useLocalFaceDetection();
  const room = useRoomContext();
  const { localParticipant } = useLocalParticipant();
  // 배너는 prop(lectureMode)이 아니라 LiveKit 실제 publish 권한과 함께 게이팅(shouldShowViewerBanner).
  // takeover로 publisher 재연결됐는데 lectureMode prop이 'viewer'로 stale 남아도 실제 canPublish가
  // true면 배너 숨김 → "송출 중인데 viewer 배너" 불일치 제거.
  const showViewerBanner = shouldShowViewerBanner(lectureMode, localParticipant?.permissions?.canPublish);

  // 서버 deleteRoom(강의 닫힘) 감지 — ROOM_DELETED 이유로 끊기면 안내 오버레이 후 이동.
  const [closedByHost, setClosedByHost] = useState(false);
  useEffect(() => {
    const onDisconnected = (reason?: DisconnectReason) => {
      clientLog.error('video', 'room disconnected', { reason: String(reason ?? 'unknown'), roomName: room.name });
      if (reason === DisconnectReason.ROOM_DELETED) {
        // 서버 deleteRoom(강의 닫힘) → 안내 오버레이 후 이동.
        setClosedByHost(true);
        setTimeout(() => onDisconnect('ended'), 2500);
      } else {
        // 네트워크·서버·토큰 오류 — 즉시 이동하되 reason 전달해 프리조인 배너 표시.
        // CLIENT_INITIATED(나가기 버튼)는 정상 퇴장이므로 'lost' 배너 미표시.
        const lost = reason != null && reason !== DisconnectReason.CLIENT_INITIATED;
        onDisconnect(lost ? 'lost' : undefined);
      }
    };
    room.on(RoomEvent.Disconnected, onDisconnected);
    return () => { room.off(RoomEvent.Disconnected, onDisconnected); };
  }, [room, onDisconnect]);

  // 참가자 패널 기본 닫힘 — 채팅 패널이 기본 열림 패널이 됨.
  const [participantsOpen, setParticipantsOpen] = useState(false);
  const [layout, setLayout] = useState<VideoLayout>(() => getMediaSettings().videoLayout);
  const [birdsEye, setBirdsEye] = useState(false);
  const [attendanceOpen, setAttendanceOpen] = useState(false);

  // 사용자가 큰 화면으로 핀한 트랙 (본인 화면 한정 — broadcast 아님)
  const [pinned, setPinned] = useState<PinnedTrack>(null);

  function togglePin(identity: string, source: Track.Source) {
    setPinned((prev) => {
      const next = prev && prev.identity === identity && prev.source === source
        ? null
        : { identity, source };
      // 핀 부여 시 focus 뷰로 자동 전환 (조감 모드도 해제)
      if (next) {
        setLayout('focus');
        setBirdsEye(false);
      }
      return next;
    });
  }

  // 누군가 화면 공유 시작/종료 시 자동으로 focus ↔ 사용자 선호 layout 전환
  // 단, 사용자가 명시적으로 핀한 상태면 자동 layout 변경 무시 (핀이 우선)
  const allTracksForPin = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: false },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  );
  const hasScreenShare = allTracksForPin.some(isVisibleScreenShare);
  const prevHasScreenShareRef = useRef(false);

  useEffect(() => {
    if (pinned) {
      // 핀이 있으면 자동 layout 전환 무시. prevRef는 갱신해서 다음 transition 추적
      prevHasScreenShareRef.current = hasScreenShare;
      return;
    }
    if (hasScreenShare && !prevHasScreenShareRef.current) {
      setLayout('focus');
      setBirdsEye(false);
    } else if (!hasScreenShare && prevHasScreenShareRef.current) {
      setLayout(getMediaSettings().videoLayout);
    }
    prevHasScreenShareRef.current = hasScreenShare;
  }, [hasScreenShare, pinned]);

  // 핀한 트랙 source가 사라지면 (참가자 퇴장·카메라 끔·공유 중단 등) 핀 자동 해제
  useEffect(() => {
    if (!pinned) return;
    const stillExists = allTracksForPin.some(
      (t) => t.participant.identity === pinned.identity && t.source === pinned.source,
    );
    if (!stillExists) setPinned(null);
  }, [pinned, allTracksForPin]);

  // ESC로 핀 해제 (focus 뷰에서만 의미)
  useEffect(() => {
    if (!pinned) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setPinned(null);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pinned]);

  function toggleLayout() {
    const next: VideoLayout = layout === 'grid' ? 'focus' : 'grid';
    setLayout(next);
    saveMediaSettings({ videoLayout: next });
    if (next === 'focus') setBirdsEye(false);
  }

  function toggleBirdsEye() {
    const next = !birdsEye;
    setBirdsEye(next);
    // 조감 모드는 그리드 위에서만 의미있음 — focus면 자동으로 grid로 전환
    if (next && layout === 'focus') {
      setLayout('grid');
      saveMediaSettings({ videoLayout: 'grid' });
    }
  }

  // 포커스(큰 화면) 해제 — 핀 제거 + 그리드로 전환(작게). X 버튼·터치 더블클릭에서 호출.
  // 선호 layout은 저장하지 않음(일시적 축소). 진행 중 화면공유가 있어도 자동 효과는 transition에만
  // 동작하므로 즉시 focus로 되돌아가지 않는다.
  function exitFocus() {
    setPinned(null);
    setBirdsEye(false);
    setLayout('grid');
  }

  return (
    <LocalFaceContext.Provider value={localFace}>
      <ConnectionBanner />
      {showViewerBanner && (
        <ViewerBanner onSwitchToPublisher={onSwitchToPublisher} />
      )}
      {showRecording && <RaisedHandsPanel />}
      <ReactionLayer />
      {/* 강의 종료 오버레이 — 서버 deleteRoom 시 노출, 2.5초 후 onDisconnect로 이동 */}
      {closedByHost && (
        <div className="absolute inset-0 z-[300] flex flex-col items-center justify-center gap-2 bg-black/80 text-white">
          <p className="text-base font-semibold">강의가 종료되었습니다</p>
          <p className="text-sm text-muted-foreground">잠시 후 이동합니다…</p>
        </div>
      )}
      {/* 그리드 row — 참가자 패널은 이 영역만 침범, 컨트롤바는 아래에서 전체 폭 유지 */}
      <div className="flex flex-1 overflow-hidden">
        <div className="flex flex-1 flex-col overflow-hidden">
          {layout === 'grid'
            ? <VideoParticipants birdsEye={birdsEye} pinned={pinned} onTogglePin={togglePin} />
            : <FocusParticipants pinned={pinned} onTogglePin={togglePin} onExitFocus={exitFocus} />}
        </div>
        {participantsOpen && (
          <ParticipantsPanel
            classId={classId}
            roomName={roomName}
            canModerate={showRecording}
            canMonitorClip={canViewAttendance}
            onNavigateDm={onNavigateDm}
            onClose={() => setParticipantsOpen(false)}
          />
        )}
      </div>
      <VideoControlBar
        onDisconnect={onDisconnect}
        showRecording={showRecording}
        canCallAbsent={canCallAbsent}
        classId={classId}
        roomName={roomName}
        participantsOpen={participantsOpen}
        onToggleParticipants={() => setParticipantsOpen((v) => { const n = !v; if (n) onCloseChat?.(); return n; })}
        onOpenAttendance={canViewAttendance && classId ? () => setAttendanceOpen(true) : undefined}
        layout={layout}
        onToggleLayout={toggleLayout}
        birdsEye={birdsEye}
        onToggleBirdsEye={toggleBirdsEye}
        chatOpen={chatOpen}
        onToggleChat={onToggleChat ? () => { setParticipantsOpen(false); onToggleChat(); } : undefined}
      />
      {permissionError && (
        <PermissionErrorOverlay error={permissionError} onClose={onClearPermissionError} />
      )}
      {attendanceOpen && classId && (
        <LectureAttendanceModal classId={classId} onClose={() => setAttendanceOpen(false)} />
      )}
    </LocalFaceContext.Provider>
  );
}

/** 활성 화자 강조 레이아웃 — 사용자 pin 우선, 그 다음 화면 공유, 그 다음 마지막으로 말한 사람의 카메라.
 *  데스크탑·모바일 공통: focused(상) + 가로 썸네일 스트립(하, 가로 스크롤). */
function FocusParticipants({ pinned, onTogglePin, onExitFocus }: { pinned: PinnedTrack; onTogglePin: (identity: string, source: Track.Source) => void; onExitFocus: () => void }) {
  const allTracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  );
  const speakers = useSpeakingParticipants();
  const participantCount = useParticipants().length; // 방 전체 참여 인원(본인 포함)
  const [lastSpeakerId, setLastSpeakerId] = useState<string | null>(null);

  // 가장 최근 활성 화자 추적 — 잠시 멈춰도 layout이 바로 흔들리지 않도록 lastSpeakerId 유지
  useEffect(() => {
    if (speakers.length > 0 && speakers[0]?.identity) {
      setLastSpeakerId(speakers[0].identity);
    }
  }, [speakers]);

  const cameraTracks = allTracks.filter((t) => t.source === Track.Source.Camera);
  const screenTracks = allTracks.filter(isVisibleScreenShare);

  // focus 우선순위: pinned > 화면 공유 > 최근 활성 화자 카메라 > 첫 번째 카메라
  const pinnedTrack = pinned
    ? allTracks.find((t) => t.participant.identity === pinned.identity && t.source === pinned.source)
    : undefined;
  const focused: TrackReferenceOrPlaceholder | undefined =
    pinnedTrack ??
    screenTracks[0] ??
    cameraTracks.find((t) => t.participant.identity === lastSpeakerId) ??
    cameraTracks[0];

  // focus 모드는 active speaker 1명에 집중 — 사이드 패널 제거 (성능 + 교육 집중).
  // 다른 참가자 카메라 보려면 grid 또는 birdseye(조감) 토글 사용.
  // LiveKit adaptiveStream이 unmount된 ParticipantTile의 video를 자동 unsubscribe.

  if (!focused) {
    return <div className="flex flex-1 items-center justify-center text-zinc-500">참가자를 기다리는 중…</div>;
  }

  const focusedArea = (
    <div className="flex flex-1 flex-col overflow-hidden min-h-0 min-w-0">
      <div
        className="flex flex-1 items-center justify-center overflow-hidden min-h-0 min-w-0"
        style={{ containerType: 'size' }}
      >
        {/* 16:9 wrapper — container query 단위(cqi/cqb)로 부모 inline/block 측정 후
            width = min(부모 너비, 부모 높이 * 16/9)로 결정. 양쪽 max 제약을 동시에 만족하면서
            aspect-ratio가 깨지지 않도록 CSS spec 한계를 우회. */}
        <div
          className="[&_.lk-participant-tile]:h-full [&_.lk-participant-tile]:w-full"
          style={{
            width: 'min(100cqi, calc(100cqb * 16 / 9))',
            aspectRatio: '16 / 9',
          }}
        >
          <ParticipantTileWithBadge
            trackRef={focused}
            isPinned={isPinnedTrack(pinned, focused)}
            onTogglePin={() => onTogglePin(focused.participant.identity, focused.source)}
            onExitFocus={onExitFocus}
            faceVariant="full"
          />
        </div>
      </div>
    </div>
  );

  return (
    // 데스크탑·모바일 공통: 세로 배치 — 위에서부터 포커스 영상 → 발화자 썸네일 스트립 → 총 인원수.
    // 좌우 패널(채널 사이드바·강의 채팅)이 열려 영상 폭이 좁아져도 포커스 영상이 전체 폭을 쓰도록
    // 우측 세로 사이드바 대신 항상 하단 스트립으로 통일.
    <div className="flex flex-col flex-1 overflow-hidden p-2 gap-2">
      {focusedArea}
      <FocusedAside />
      {/* 참여 인원수 — 맨 아래(방 전체 참여 인원). 포커스 영상·스트립 아래에 배치.
          화상 무대는 라이트 테마에서도 의도적 다크라 테마 토큰 대신 고정 밝은색으로 대비 확보. */}
      <div className="flex shrink-0 items-center justify-start gap-1.5 px-1 text-xs font-medium text-white/70">
        <Users size={13} />
        {participantCount}명
      </div>
    </div>
  );
}

/** 컨트롤바 보조 액션을 묶는 ⋯ 메뉴.
 *  강사·수강생 모두 동일 위치/스타일, 강사 전용 항목은 isModerator일 때만 노출. */
function MoreActionsMenu({
  isModerator,
  compact,
  showLabels,
  layout,
  onToggleLayout,
  birdsEye,
  onToggleBirdsEye,
  participantsOpen,
  onToggleParticipants,
  onOpenSettings,
  onOpenAttendance,
  onMuteAll,
  muteAllLoading,
  onRemoveAll,
  removeAllLoading,
  isScreenOn,
  onToggleScreenShare,
  handRaised,
  onToggleHand,
  onCallAbsent,
  onCloseLecture,
}: {
  isModerator: boolean;
  compact?: boolean;
  showLabels?: boolean;
  layout?: VideoLayout;
  onToggleLayout?: () => void;
  birdsEye?: boolean;
  onToggleBirdsEye?: () => void;
  participantsOpen?: boolean;
  onToggleParticipants?: () => void;
  onOpenSettings: () => void;
  onOpenAttendance?: () => void;
  onMuteAll: () => void;
  muteAllLoading: boolean;
  onRemoveAll?: () => void;
  removeAllLoading?: boolean;
  isScreenOn?: boolean;
  onToggleScreenShare?: () => void;
  handRaised?: boolean;
  onToggleHand?: () => void;
  onCallAbsent?: () => void;
  onCloseLecture?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const { send } = useDataChannel(REACTION_TOPIC);
  const { localParticipant } = useLocalParticipant();

  async function sendReaction(emoji: (typeof REACTION_EMOJIS)[number]) {
    setOpen(false);
    if (!send) return;
    try {
      await send(encodeReactionPayload(emoji), { reliable: false });
    } catch (err) {
      console.error('[reaction] send failed', err);
    }
    const senderName = getReactionSenderName(localParticipant, REACTION_LOCAL_SENDER_FALLBACK);
    window.dispatchEvent(new CustomEvent(REACTION_EVENT, { detail: { emoji, senderName } }));
  }

  function handle(fn?: () => void) {
    return () => {
      if (fn) fn();
      setOpen(false);
    };
  }

  return (
    <div className="relative">
      <button
        ref={btnRef}
        onClick={() => setOpen((v) => !v)}
        aria-label="더보기"
        aria-expanded={open}
        className={`flex items-center justify-center gap-1.5 rounded-full bg-control/50 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-control-strong hover:text-foreground-strong ${compact ? 'h-11 w-11' : 'px-3.5 py-2'}`}
      >
        <MoreHorizontal size={15} />
        {showLabels && <span>더보기</span>}
      </button>
      <PortalPopover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={btnRef}
        align="right"
        panelClassName="max-h-[calc(100vh-5rem)] w-56 overflow-y-auto rounded-lg border border-control bg-surface-raised py-1 shadow-xl"
      >
            {/* 좁을 때 전용 리액션 이모지 행 — 컨트롤바에서 리액션이 빠지므로 메뉴로 노출.
                (⋯ 메뉴는 PortalPopover로 body에 portal돼 스테이지 컨테이너 밖이라 CSS 컨테이너쿼리가
                닿지 않음 → 뷰포트 sm:hidden 대신 JS compact로 표시 분기.) */}
            {compact && (
              <div className="border-b border-control/60 px-2 py-1.5">
                <p className="mb-1 px-1 text-[10px] text-subtle-foreground">리액션</p>
                <div className="flex gap-0.5">
                  {REACTION_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      onClick={() => void sendReaction(emoji)}
                      className="flex-1 rounded py-1 text-xl transition-transform hover:scale-125"
                      aria-label={`${emoji} 리액션`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {/* 손들기·화면공유 — 좁을 때만 메뉴에 노출(넓으면 컨트롤바에 직접 버튼). 하단 버튼 과밀 완화. */}
            {compact && onToggleHand && (
              <MenuItem
                icon={<Hand size={14} className={handRaised ? 'text-amber-500' : undefined} />}
                label={handRaised ? '손 내리기' : '손 들기'}
                active={handRaised}
                onClick={handle(onToggleHand)}
              />
            )}
            {compact && onToggleScreenShare && (
              <MenuItem
                icon={isScreenOn ? <MonitorOff size={14} /> : <MonitorUp size={14} />}
                label={isScreenOn ? '화면 공유 중지' : '화면 공유'}
                active={isScreenOn}
                onClick={handle(onToggleScreenShare)}
              />
            )}
            {onToggleLayout && (
              <MenuItem
                icon={layout === 'focus' ? <LayoutGrid size={14} /> : <Focus size={14} />}
                label={layout === 'focus' ? '그리드 보기' : '활성 화자 보기'}
                onClick={handle(onToggleLayout)}
              />
            )}
            {isModerator && onToggleBirdsEye && (
              <MenuItem
                icon={<LayoutGrid size={14} />}
                label={birdsEye ? '조감 모드 끄기' : '조감 모드 (7×7)'}
                description={birdsEye ? undefined : '최대 49명을 한 화면에'}
                active={birdsEye}
                onClick={handle(onToggleBirdsEye)}
              />
            )}
            {onToggleParticipants && (
              <MenuItem
                icon={<Users size={14} />}
                label={participantsOpen ? '참가자 패널 닫기' : '참가자 패널'}
                active={participantsOpen}
                onClick={handle(onToggleParticipants)}
              />
            )}
            {isModerator && onOpenAttendance && (
              <MenuItem icon={<History size={14} />} label="출입 기록" onClick={handle(onOpenAttendance)} />
            )}
            <MenuItem icon={<Settings size={14} />} label="설정" onClick={handle(onOpenSettings)} />
            {onCallAbsent && (
              <>
                <div className="my-1 border-t border-control/60" />
                <MenuItem
                  icon={<Bell size={14} className="text-blue-400" />}
                  label="수강생 호출"
                  onClick={handle(onCallAbsent)}
                />
              </>
            )}
            {isModerator && (
              <>
                {/* call-absent 블록이 이미 구분선을 그렸으면 중복 방지 */}
                {!onCallAbsent && <div className="my-1 border-t border-control/60" />}
                <MenuItem
                  icon={<MicOff size={14} className="text-red-400" />}
                  label="전체 음소거"
                  onClick={handle(() => { if (!muteAllLoading) onMuteAll(); })}
                  disabled={muteAllLoading}
                />
                {onRemoveAll && (
                  <MenuItem
                    icon={<UserX size={14} className="text-red-400" />}
                    label="참여자 모두 퇴장"
                    onClick={handle(() => { if (!removeAllLoading) onRemoveAll(); })}
                    disabled={removeAllLoading}
                  />
                )}
              </>
            )}
            {/* 강의 종료하기 — 모더레이터 전용, 메뉴 최하단. deleteRoom으로 전원 연결 종료 */}
            {onCloseLecture && (
              <>
                <div className="my-1 border-t border-control/60" />
                <MenuItem
                  icon={<Power size={14} className="text-red-400" />}
                  label="강의 종료하기"
                  onClick={handle(onCloseLecture)}
                  danger
                />
              </>
            )}
      </PortalPopover>
    </div>
  );
}

function MenuItem({
  icon,
  label,
  description,
  onClick,
  active,
  disabled,
  danger,
}: {
  icon: React.ReactNode;
  label: string;
  description?: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`flex w-full items-center gap-2 px-3 py-2 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        danger
          ? 'text-red-400 hover:bg-red-500/10'
          : active ? 'bg-orange-600/15 text-orange-300' : 'text-foreground-bright hover:bg-control'
      }`}
    >
      {icon}
      <span className="flex flex-col">
        <span>{label}</span>
        {description && <span className="text-[10px] text-subtle-foreground">{description}</span>}
      </span>
    </button>
  );
}

/** 화상 컨트롤바 (음성 채널과 동일 디자인) */
function VideoControlBar({
  onDisconnect,
  showRecording,
  canCallAbsent,
  classId,
  roomName,
  participantsOpen,
  onToggleParticipants,
  onOpenAttendance,
  layout,
  onToggleLayout,
  birdsEye,
  onToggleBirdsEye,
  chatOpen,
  onToggleChat,
}: {
  onDisconnect: (reason?: UseLiveKitDisconnectReason) => void;
  showRecording?: boolean;
  canCallAbsent?: boolean;
  classId?: string;
  roomName?: string;
  participantsOpen?: boolean;
  onToggleParticipants?: () => void;
  onOpenAttendance?: () => void;
  layout?: VideoLayout;
  onToggleLayout?: () => void;
  birdsEye?: boolean;
  onToggleBirdsEye?: () => void;
  chatOpen?: boolean;
  onToggleChat?: () => void;
}) {
  const { localParticipant } = useLocalParticipant();
  const { toast } = useToast();
  const { socket } = useSocket();
  const isMicOn = localParticipant.isMicrophoneEnabled;
  const isCamOn = localParticipant.isCameraEnabled;
  const isScreenOn = localParticipant.isScreenShareEnabled;

  // 강의 모더레이터(canCallAbsent 또는 showRecording)가 유일 강사인지 감지 — 퇴장 경고용.
  const allParticipants = useParticipants();
  const isCurrentUserModerator = !!(showRecording || canCallAbsent);
  // publisher 권한이 있는 참가자 = 강사로 판별. 본인 포함.
  const moderatorCount = allParticipants.filter((p) => p.permissions?.canPublish).length;
  // 입장 직후 permissions가 아직 로드되지 않은 참가자가 있으면 과소집계로 "유일 강사"를 잘못
  // 띄울 수 있다 → 미로딩 참가자가 하나라도 있으면 경고를 보수적으로 보류(완만한 메시지).
  const allPermissionsLoaded = allParticipants.every((p) => p.permissions != null);
  const isSoleModerator = isCurrentUserModerator && moderatorCount <= 1 && allPermissionsLoaded;

  const [handRaised, setHandRaised] = useState(false);
  const [muteAllLoading, setMuteAllLoading] = useState(false);
  const [removeAllLoading, setRemoveAllLoading] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // confirm 모달 상태 — null이면 닫힘, 값이 있으면 메시지+실행할 콜백 보관
  const [confirmState, setConfirmState] = useState<{ message: string; onConfirm: () => void; confirmLabel?: string } | null>(null);

  // 수강생 호출 다이얼로그 상태
  const [callDialogOpen, setCallDialogOpen] = useState(false);
  const [callMessage, setCallMessage] = useState('수업이 곧 시작됩니다. 강의실로 들어와 주세요! 🔔');
  const [callSending, setCallSending] = useState(false);
  const callTextareaRef = useRef<HTMLTextAreaElement>(null);

  // 컨트롤바 가용 폭 측정 — 뷰포트가 아니라 "영상 영역(컨트롤바)" 실제 폭 기준 반응형.
  // 좌우 패널(채널 사이드바·강의 채팅)이 열려 영상 영역이 좁아진 작은 노트북에서, 뷰포트는 넓어도
  // 버튼이 깨지던 문제 해결. compact=모바일식(아이콘만+보조버튼 ⋯메뉴), showLabels=텍스트 라벨.
  const barRef = useRef<HTMLDivElement>(null);
  const [barWidth, setBarWidth] = useState<number | null>(null);
  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    // border-box(=패딩 포함 가용 폭) 기준 측정. content-box(contentRect)로 재면 compact가 좌우 패딩
    // (px-4↔px-2, 16px 차)을 바꿔 측정값이 흔들려 600 경계에서 무한 토글이 난다(RO loop 에러).
    // border-box는 패딩 변화와 무관하므로 피드백 루프가 끊긴다.
    const measure = (w?: number) => { if (w) setBarWidth(w); };
    measure(el.offsetWidth); // 첫 측정 — RO 첫 콜백 전에 가용 폭 반영(초기 플래시 완화)
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      measure(entries[0]?.borderBoxSize?.[0]?.inlineSize ?? el.offsetWidth);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const compact = barWidth !== null && barWidth < 600;
  const showLabels = barWidth !== null && barWidth >= 860;

  // 호출 다이얼로그가 열리면 메시지 입력란에 포커스
  useEffect(() => {
    if (callDialogOpen) callTextareaRef.current?.focus();
  }, [callDialogOpen]);

  // useLocalParticipant 훅은 attributes 변경에 재렌더를 트리거하지 않으므로 직접 listen
  useEffect(() => {
    const sync = () => setHandRaised(isHandRaised(localParticipant.attributes?.['handRaised']));
    sync();
    localParticipant.on(ParticipantEvent.AttributesChanged, sync);
    return () => { localParticipant.off(ParticipantEvent.AttributesChanged, sync); };
  }, [localParticipant]);

  // 입장 시 마이크 default OFF — 사용자가 못 들리는 거 모르고 발언하는 케이스 방지용 join당 1회 hint.
  // ref를 플래그로 사용해 재입장(disconnect 후 mount)마다 다시 노출. toast는 안정 ref.
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const micOffHintShownRef = useRef(false);
  useEffect(() => {
    if (micOffHintShownRef.current) return;
    micOffHintShownRef.current = true;
    toastRef.current('마이크가 꺼진 채로 입장했습니다. 발언하려면 마이크 버튼을 켜주세요.', 'info');
  }, []);

  // 마이크 트랙이 publish되면 저장된 노이즈 캔슬레이션 설정을 자동 적용 (실패 시 영속 OFF)
  useEffect(() => {
    const apply = async () => {
      const pub = localParticipant.getTrackPublication(Track.Source.Microphone);
      const track = pub?.track as LocalAudioTrack | undefined;
      if (!track) return;
      const cur = getMediaSettings();
      if (!cur.noiseSuppression) return;
      const ok = await applyNoiseSuppression(track, true);
      if (!ok) saveMediaSettings({ noiseSuppression: false });
    };
    void apply();
    localParticipant.on(ParticipantEvent.LocalTrackPublished, apply);
    return () => { localParticipant.off(ParticipantEvent.LocalTrackPublished, apply); };
  }, [localParticipant]);

  async function handleToggleMic() {
    try {
      await localParticipant.setMicrophoneEnabled(!isMicOn);
    } catch (err) {
      console.error('toggle mic failed:', err);
      toast('마이크를 변경할 수 없습니다', 'error');
    }
  }

  async function handleToggleCam() {
    const next = !isCamOn;
    try {
      await localParticipant.setCameraEnabled(next);
      useCameraStore.getState().setUserEnabled(next);
    } catch (err) {
      console.error('toggle cam failed:', err);
      toast('카메라를 변경할 수 없습니다', 'error');
    }
  }

  async function toggleHand() {
    try {
      // 손 든 시점을 timestamp로 저장하면 강사 패널에서 손 든 순서대로 정렬할 수 있음
      await localParticipant.setAttributes({ handRaised: handRaised ? 'false' : String(Date.now()) });
    } catch (err) {
      console.error('toggle hand failed:', err);
      // 사용자 피드백 — UI 상태는 AttributesChanged 이벤트로 자동 동기화되므로 별도 rollback 불필요.
      toast('손들기 처리에 실패했습니다. 다시 시도해주세요.', 'error');
    }
  }

  function toggleScreenShare() {
    if (!isScreenOn) {
      // 첫 클릭 시 소리 공유 안내 — sessionStorage로 세션당 1회만 표시.
      try {
        if (!safeSessionStorage.getItem('campfire:screenshare-audio-hint')) {
          toast('소리를 같이 송출하려면 "탭" 선택 + "탭 오디오 공유" 체크 (Chrome/Edge만)', 'info');
          safeSessionStorage.setItem('campfire:screenshare-audio-hint', '1');
        }
      } catch { /* private mode 등 */ }
    }
    // 화면공유 시작 시: picker 취소(NotAllowedError)를 권한 오류로 오인하지 않도록 플래그 +
    // 로컬 catch(취소는 무시). 종료는 reject 없음.
    const starting = !isScreenOn;
    if (starting) screenShareToggleInFlight = true;
    localParticipant
      .setScreenShareEnabled(starting, { audio: true })
      .catch((err: unknown) => {
        // picker 취소·권한 거부(NotAllowedError·AbortError)는 사용자 의도이므로 무시.
        // 그 외 실패(스트림 생성 불가 등)는 조용한 실패 대신 안내한다 — TASK-6272.
        const name = err instanceof DOMException || err instanceof Error ? err.name : '';
        if (starting && name !== 'NotAllowedError' && name !== 'AbortError') {
          toast('화면 공유를 시작하지 못했습니다. 다시 시도해 주세요.', 'error');
        }
      })
      .finally(() => { setTimeout(() => { screenShareToggleInFlight = false; }, 1000); });
  }

  function sendLectureCall() {
    if (!classId || !socket || callSending) return;
    setCallSending(true);
    socket.emit('lecture:call-absent', { classId, message: callMessage }, (res: { ok?: boolean; sentCount?: number; failCount?: number; error?: string } | undefined) => {
      setCallSending(false);
      setCallDialogOpen(false);
      if (res?.ok) {
        const count = res.sentCount ?? 0;
        if (count > 0) {
          toast(`${count}명에게 호출을 보냈습니다${res.failCount ? ` (${res.failCount}명 실패)` : ''}`, 'success');
        } else {
          toast('호출할 대상이 없습니다', 'error');
        }
      } else {
        toast(res?.error ?? '호출 실패', 'error');
      }
    });
  }

  async function muteAll() {
    if (!classId || !roomName) return;
    setConfirmState({
      message: '현재 강의실의 모든 참가자 마이크를 끕니다. 계속할까요?',
      onConfirm: () => { setConfirmState(null); void doMuteAll(); },
    });
  }

  async function doMuteAll() {
    setMuteAllLoading(true);
    try {
      const res = await fetch('/api/v1/livekit/mute-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId, roomName }),
      });
      if (!res.ok) {
        toast('전체 음소거 실패', 'error');
      } else {
        // 일부만 mute된 경우 강사에게 명시 — server에서 ok=false로 반환.
        const json = await res.json().catch(() => null) as { data?: { ok: boolean; mutedCount: number; attemptedCount: number } } | null;
        if (json?.data && !json.data.ok) {
          toast(`일부 참가자만 음소거됨 (${json.data.mutedCount}/${json.data.attemptedCount})`, 'error');
        } else if (json?.data) {
          toast(`전체 음소거 완료 (${json.data.mutedCount}명)`, 'success');
        }
      }
    } catch {
      toast('네트워크 오류로 음소거 실패', 'error');
    } finally {
      setMuteAllLoading(false);
    }
  }

  async function removeAll() {
    if (!classId || !roomName) return;
    setConfirmState({
      message: '현재 강의실의 모든 참가자를 강제 퇴장시킵니다. 본인은 유지됩니다. 계속할까요?',
      onConfirm: () => { setConfirmState(null); void doRemoveAll(); },
    });
  }

  async function doRemoveAll() {
    setRemoveAllLoading(true);
    try {
      const res = await fetch('/api/v1/livekit/remove-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId, roomName }),
      });
      if (!res.ok) {
        toast('전체 퇴장 실패', 'error');
      } else {
        const json = await res.json().catch(() => null) as { data?: { ok: boolean; removedCount: number; attemptedCount: number } } | null;
        if (json?.data && !json.data.ok) {
          toast(`일부 참가자만 퇴장됨 (${json.data.removedCount}/${json.data.attemptedCount})`, 'error');
        } else if (json?.data) {
          toast(`전체 퇴장 완료 (${json.data.removedCount}명)`, 'success');
        }
      }
    } catch {
      toast('네트워크 오류로 퇴장 실패', 'error');
    } finally {
      setRemoveAllLoading(false);
    }
  }

  return (
    <>
    <div ref={barRef} className={`flex flex-nowrap items-center justify-center overflow-x-auto border-t border-border-strong bg-surface-panel py-2 min-h-[60px] pb-[calc(0.5rem+env(safe-area-inset-bottom))] ${compact ? 'gap-2 px-2' : 'gap-1.5 px-4'}`}>
      {/* 마이크 — 좁을 때 아이콘만(44px 터치 타깃), 넓으면 텍스트·디바이스 드롭다운 */}
      <div className={`flex items-center rounded-full transition-colors shrink-0 ${isMicOn ? 'bg-control' : 'bg-red-600/80'}`}>
        <button
          onClick={() => { void handleToggleMic(); }}
          className={`flex items-center justify-center gap-1.5 text-[13px] font-medium ${compact ? 'h-11 w-11' : 'py-2 pl-3.5 pr-1'} ${isMicOn ? 'text-foreground-strong' : 'text-white'}`}
          aria-label={isMicOn ? '마이크 끄기' : '마이크 켜기'}
        >
          {isMicOn ? <Mic size={15} /> : <MicOff size={15} />}
          {showLabels && <span>{isMicOn ? '마이크' : '음소거'}</span>}
        </button>
        {!compact && <div className="h-4 w-px bg-control-strong/40" />}
        {!compact && <div><DeviceDropdown kind="audioinput" /></div>}
      </div>

      {/* 카메라 — OFF 시 bg-zinc-700으로 mic-off처럼 뚜렷하게 구분 */}
      <div className={`flex items-center rounded-full transition-colors shrink-0 ${isCamOn ? 'bg-control' : 'bg-zinc-700'}`}>
        <button
          onClick={() => { void handleToggleCam(); }}
          className={`flex items-center justify-center gap-1.5 text-[13px] font-medium ${compact ? 'h-11 w-11' : 'py-2 pl-3.5 pr-1'} ${isCamOn ? 'text-foreground-strong' : 'text-zinc-400'}`}
          aria-label={isCamOn ? '카메라 끄기' : '카메라 켜기'}
        >
          {isCamOn ? <VideoIcon size={15} /> : <VideoOff size={15} />}
          {showLabels && <span>{isCamOn ? '카메라' : '카메라 끔'}</span>}
        </button>
        {!compact && <div className="h-4 w-px bg-control-strong/40" />}
        {!compact && <div><DeviceDropdown kind="videoinput" /></div>}
      </div>

      {/* 화면 공유 — 넓을 때만 컨트롤바에 노출. 좁으면 ⋯ 메뉴로 이동(하단 버튼 과밀 완화). */}
      {!compact && (
        <button
          onClick={toggleScreenShare}
          className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-medium transition-colors shrink-0 justify-center ${
            isScreenOn
              ? 'bg-blue-600 text-white hover:bg-blue-500'
              : 'bg-control/50 text-muted-foreground hover:bg-control-strong hover:text-foreground-strong'
          }`}
          title={isScreenOn ? '공유 중지' : '화면 공유 (소리를 같이 송출하려면 "탭" + "탭 오디오 공유" 체크)'}
          aria-label={isScreenOn ? '화면 공유 중지' : '화면 공유'}
        >
          {isScreenOn ? <MonitorOff size={15} /> : <MonitorUp size={15} />}
          {showLabels && <span>{isScreenOn ? '공유 중지' : '화면 공유'}</span>}
        </button>
      )}

      {!compact && <div className="mx-1 h-6 w-px bg-control" />}
      {/* 리액션은 좁을 때 숨김 — 폭 우선순위 낮음 (⋯ 메뉴에 모바일 리액션 행으로 노출) */}
      {!compact && <div className="shrink-0"><ReactionPicker /></div>}
      {/* 손 들기 — 넓을 때만 컨트롤바에 노출. 좁으면 ⋯ 메뉴로 이동. */}
      {!compact && (
        <button
          onClick={toggleHand}
          aria-label={handRaised ? '손 내리기' : '손 들기'}
          className={`flex items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-medium transition-colors shrink-0 ${
            handRaised
              ? 'bg-amber-500 text-zinc-900 hover:bg-amber-400'
              : 'bg-control/50 text-muted-foreground hover:bg-control-strong hover:text-foreground-strong'
          }`}
        >
          <Hand size={15} className={handRaised ? 'animate-pulse' : ''} />
          {showLabels && <span>{handRaised ? '손 내리기' : '손 들기'}</span>}
        </button>
      )}

      {onToggleChat && (
        <button
          onClick={onToggleChat}
          aria-label={chatOpen ? '채팅 닫기' : '채팅 열기'}
          className={`flex items-center justify-center gap-1.5 rounded-full text-[13px] font-medium transition-colors shrink-0 ${compact ? 'h-11 w-11' : 'px-3.5 py-2'} ${
            chatOpen ? 'bg-orange-500/20 text-orange-700 dark:text-orange-300 hover:bg-orange-500/30' : 'bg-control/50 text-muted-foreground hover:bg-control-strong hover:text-foreground-strong dark:hover:text-white'
          }`}
        >
          <MessageSquare size={15} />
          {showLabels && <span>채팅</span>}
        </button>
      )}

      {/* 보조 액션 — ⋯ 더보기 메뉴로 묶음 (강사·수강생 모두 동일 위치) */}
      <div className="shrink-0">
        <MoreActionsMenu
          isModerator={!!showRecording}
          compact={compact}
          showLabels={showLabels}
          layout={layout}
          onToggleLayout={onToggleLayout}
          birdsEye={birdsEye}
          onToggleBirdsEye={onToggleBirdsEye}
          participantsOpen={participantsOpen}
          onToggleParticipants={onToggleParticipants}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenAttendance={onOpenAttendance}
          onMuteAll={muteAll}
          muteAllLoading={muteAllLoading}
          onRemoveAll={removeAll}
          removeAllLoading={removeAllLoading}
          isScreenOn={isScreenOn}
          onToggleScreenShare={toggleScreenShare}
          handRaised={handRaised}
          onToggleHand={toggleHand}
          onCallAbsent={canCallAbsent ? () => setCallDialogOpen(true) : undefined}
          onCloseLecture={canCallAbsent ? () => setConfirmState({
            message: '강의를 종료하시겠습니까? 모든 참가자의 연결이 종료됩니다.',
            confirmLabel: '강의 종료',
            onConfirm: () => {
              setConfirmState(null);
              void (async () => {
                try {
                  await fetch(`/api/v1/classes/${classId}/lecture/close`, { method: 'POST' });
                } catch { /* 무시 — deleteRoom이 곧 모두를 끊음 */ }
                onDisconnect();
              })();
            },
          }) : undefined}
        />
      </div>

      {/* 퇴장 */}
      {!compact && <div className="mx-1 h-6 w-px bg-control" />}
      <button
        onClick={() => setConfirmState(isSoleModerator
          ? { message: '현재 참여 중인 유일한 강사입니다. 나가면 강의가 자동 종료됩니다. 계속할까요?', onConfirm: () => { setConfirmState(null); onDisconnect(); }, confirmLabel: '강의 종료' }
          : { message: '강의에서 나가시겠습니까?', onConfirm: () => { setConfirmState(null); onDisconnect(); }, confirmLabel: '나가기' })}
        className={`flex items-center justify-center gap-1.5 rounded-full bg-red-600 text-[13px] font-medium text-white hover:bg-red-500 transition-colors shrink-0 ${compact ? 'h-11 w-11' : 'px-4 py-2'}`}
        aria-label="퇴장"
      >
        <PhoneOff size={15} />
        {showLabels && <span>퇴장</span>}
      </button>

      <MediaSettingsModal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
    {confirmState && (
      <ConfirmDialog
        message={confirmState.message}
        confirmLabel={confirmState.confirmLabel}
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState(null)}
      />
    )}
    {callDialogOpen && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => !callSending && setCallDialogOpen(false)}>
        <div role="dialog" aria-modal="true" aria-labelledby="call-absent-title" className="w-full max-w-md rounded-xl border border-border-strong bg-surface p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
          <h3 id="call-absent-title" className="text-sm font-semibold text-foreground-strong">수강생 호출</h3>
          <p className="mt-1 text-xs text-muted-foreground">강의에 아직 들어오지 않은 수강생에게 DM으로 호출 메시지를 보냅니다.</p>
          <textarea
            ref={callTextareaRef}
            value={callMessage}
            onChange={(e) => setCallMessage(e.target.value)}
            rows={3}
            maxLength={500}
            className="mt-3 w-full resize-none rounded-lg border border-border-strong bg-input-bg p-2.5 text-sm text-foreground-bright focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-500"
          />
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setCallDialogOpen(false)} disabled={callSending} className="rounded-lg px-3 py-1.5 text-sm text-hover-foreground hover:bg-control disabled:opacity-50">취소</button>
            <button type="button" onClick={sendLectureCall} disabled={callSending} className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50">{callSending ? '발송 중…' : '발송'}</button>
          </div>
        </div>
      </div>
    )}
    </>
  );
}

/** 비디오 그리드 — 기본 4컬럼(25명/페이지), 강사용 조감모드는 7×7(49명/페이지) */
function VideoParticipants({ birdsEye, pinned, onTogglePin }: {
  birdsEye?: boolean;
  pinned?: PinnedTrack;
  onTogglePin?: (identity: string, source: Track.Source) => void;
}) {
  const [currentPage, setCurrentPage] = useState(0);
  // 모바일(<640px)은 2열, sm+ 4열. birdsEye(관리자 조감)는 모바일 무관 7열 유지.
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  const cols = birdsEye ? 7 : (isMobile ? 2 : 4);
  const ITEMS_PER_PAGE = birdsEye ? 49 : (isMobile ? 8 : 25);

  // 그리드에는 영상 트랙만 — 마이크는 RoomAudioRenderer가 별도로 처리한다.
  // (마이크를 포함하면 비디오 없는 빈 타일이 'xxx\'s screen'으로 잘못 라벨링되어 그려짐)
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  );

  // 화면 공유 트랙은 publish된 경우만 표시 — 본인(LocalTrackPublication)도 포함
  const filteredTracks = tracks.filter((t) => t.source !== Track.Source.ScreenShare || isVisibleScreenShare(t));

  // 정렬: 화면 공유 → 본인 카메라 → 나머지 카메라 이름순(한글/영문 혼합 'ko' locale)
  // useMemo로 안정화 — 참가자 목록·소스 구성이 바뀔 때만 재정렬
  // publication?.trackSid을 key에 포함해야 함 — withPlaceholder:true라 카메라 OFF 참가자는
  // placeholder(publication 없음)로 오고, 카메라를 켜면 같은 identity·source로 실제 트랙이 온다.
  // trackSid를 빼면 key가 안 바뀌어 useMemo가 옛 placeholder ref를 유지 → 신규 참가자 카메라가
  // 검정으로만 보이고 레이아웃 토글(재마운트) 전엔 안 붙는 버그.
  const trackIdentityKey = filteredTracks
    .map((t) => `${t.participant.identity}:${t.source}:${t.publication?.trackSid ?? ''}`)
    .join(',');
  const orderedTracks = useMemo(() => {
    const screenShareSorted = filteredTracks.filter((t) => t.source === Track.Source.ScreenShare);
    const cameraSorted = filteredTracks
      .filter((t) => t.source === Track.Source.Camera)
      .sort((a, b) => {
        if (a.participant.isLocal) return -1;
        if (b.participant.isLocal) return 1;
        const an = a.participant.name ?? a.participant.identity;
        const bn = b.participant.name ?? b.participant.identity;
        return an.localeCompare(bn, 'ko');
      });
    return [...screenShareSorted, ...cameraSorted];
  }, [trackIdentityKey]);

  const participants = useParticipants();

  const { totalPages, safePage: safeCurrentPage, start: pageStart, end: pageEnd } = getGridPageMetrics(
    orderedTracks.length,
    ITEMS_PER_PAGE,
    currentPage,
  );
  const paginatedTracks = orderedTracks.slice(pageStart, pageEnd);

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden">
      {participants.length === 1 && (
        <div className="pointer-events-none absolute inset-x-0 top-1/2 z-10 flex -translate-y-1/2 justify-center">
          <span className="rounded-full bg-zinc-800/70 px-4 py-1.5 text-xs text-zinc-300 backdrop-blur-sm">
            다른 참가자를 기다리는 중…
          </span>
        </div>
      )}
      <div className="flex-1 overflow-y-auto p-2">
        {/* 컬럼 수 동적 (4 또는 7) — row는 참가자 수에 맞춰 자동, 각 타일은 16:9 유지 */}
        <div
          className="grid gap-2"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        >
          {paginatedTracks.map((tr, i) => {
            // 그리드 더블클릭 포커스는 화면공유 타일에만 허용 — 참가자 카메라(얼굴)는 확대 불가(정책).
            // 카메라에 onTogglePin을 안 주면 canPin=false라 더블클릭/커서가 비활성된다.
            // (부수효과: 카메라 OFF 참가자를 핀했다가 자동해제되며 공유화면으로 폴백되던 버그도 함께 제거 — TASK-6233)
            const canFocus = tr.source === Track.Source.ScreenShare;
            return (
              <div key={`${tr.participant.identity}-${tr.source}-${i}`} className="aspect-video">
                <ParticipantTileWithBadge
                  trackRef={tr}
                  compact={birdsEye}
                  isPinned={pinned ? isPinnedTrack(pinned, tr) : false}
                  onTogglePin={onTogglePin && canFocus ? () => onTogglePin(tr.participant.identity, tr.source) : undefined}
                  faceVariant="dot"
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* 페이지네이션 — 모바일은 ‹ n/N › 압축, sm+는 번호 나열 + 카운트 */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-1.5 border-t border-border bg-popover/60 px-4 py-2">
          <button
            onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
            disabled={safeCurrentPage === 0}
            className="flex min-h-[40px] items-center rounded px-3 py-1 text-xs text-hover-foreground hover:bg-control hover:text-foreground-strong disabled:opacity-30 disabled:hover:bg-transparent"
            aria-label="이전 페이지"
          >
            ←<span className="hidden sm:inline ml-1">이전</span>
          </button>
          {/* 모바일: 현재/전체 압축 표기 */}
          <span className="sm:hidden min-w-[3rem] text-center text-xs font-medium tabular-nums text-foreground-bright">
            {safeCurrentPage + 1} / {totalPages}
          </span>
          {/* sm+: 페이지 번호 나열 */}
          <div className="hidden sm:flex items-center gap-1.5">
            {Array.from({ length: totalPages }, (_, i) => (
              <button
                key={i}
                onClick={() => setCurrentPage(i)}
                className={`h-7 w-7 rounded text-xs font-medium transition-colors ${
                  i === safeCurrentPage
                    ? 'bg-orange-600 text-white'
                    : 'text-hover-foreground hover:bg-control hover:text-foreground-strong'
                }`}
              >
                {i + 1}
              </button>
            ))}
          </div>
          <button
            onClick={() => setCurrentPage((p) => Math.min(totalPages - 1, p + 1))}
            disabled={safeCurrentPage >= totalPages - 1}
            className="flex min-h-[40px] items-center rounded px-3 py-1 text-xs text-hover-foreground hover:bg-control hover:text-foreground-strong disabled:opacity-30 disabled:hover:bg-transparent"
            aria-label="다음 페이지"
          >
            <span className="hidden sm:inline mr-1">다음</span>→
          </button>
          <span className="hidden sm:inline ml-2 text-[11px] text-muted-foreground">
            {orderedTracks.length}명 중 {safeCurrentPage * ITEMS_PER_PAGE + 1}-{Math.min((safeCurrentPage + 1) * ITEMS_PER_PAGE, orderedTracks.length)}
          </span>
        </div>
      )}
    </div>
  );
}

/** PiPView 안에서만 사용하는 viewport adapter — _lib의 pure clamp가 받는 viewport 형태로 window를 wrap한다. */
function getWindowViewport() {
  return { width: window.innerWidth, height: window.innerHeight };
}

function PiPView({ onMaximize, onClose }: { onMaximize: () => void; onClose: () => void }) {
  const { localParticipant } = useLocalParticipant();
  const participants = useParticipants();
  const isMuted = !localParticipant.isMicrophoneEnabled;
  const isCamOff = !localParticipant.isCameraEnabled;
  const camTrack = localParticipant.getTrackPublication(Track.Source.Camera);
  const { toast: pipToast } = useToast();
  const [confirmLeave, setConfirmLeave] = useState(false);

  async function handlePipToggleMic() {
    try {
      await localParticipant.setMicrophoneEnabled(!localParticipant.isMicrophoneEnabled);
    } catch (err) {
      console.error('pip toggle mic failed:', err);
      pipToast('마이크를 변경할 수 없습니다', 'error');
    }
  }

  async function handlePipToggleCam() {
    const next = !localParticipant.isCameraEnabled;
    try {
      await localParticipant.setCameraEnabled(next);
      useCameraStore.getState().setUserEnabled(next);
    } catch (err) {
      console.error('pip toggle cam failed:', err);
      pipToast('카메라를 변경할 수 없습니다', 'error');
    }
  }

  // 활성 화면공유 트랙 — 첫 번째 visible 1개만 PIP 위에 stack (다중 공유는 무시).
  // useTracks가 race 구간에 isSubscribed=undefined 트랙을 반환할 수 있으므로 isVisibleScreenShareTrack로 필터.
  const screenShareTracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }]);
  const activeShareRef = screenShareTracks.find((t) => isVisibleScreenShareTrack(t, Track.Source.ScreenShare));

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<PipPosition | null>(null);
  // width: null이면 className w-48/sm:w-80 fallback, 로드 후 inline style이 override.
  // localStorage는 SSR 안전 위해 초기 state가 아닌 useEffect에서 로드.
  const [width, setWidth] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number; moved: boolean } | null>(null);
  const camContainerRef = useRef<HTMLDivElement | null>(null);
  // 강의 PiP도 FullRoomBody와 동일하게 captureStream 기반 검출(useLocalFaceDetection)로 통일.
  // 기존 DOM video 기반(useFaceOverlay(camVideoEl))은 PiP 전환 시 미감지(absent)로 떨어져
  // facePresent=false → 1분 뒤 자리비움으로 오작동했다. captureStream은 RoomCameraSync가
  // mode 무관 상주하며 채우므로 full↔pip 전환과 무관한 단일·안정 소스다.
  const faceState = useLocalFaceDetection();

  // 초기 width 복원: 저장값(clamp) → 뷰포트 기반 default(모바일 192 / 데스크탑 320).
  // 자유 리사이즈의 하한은 항상 기본폭(= 현재 제공 크기)이라 저장값도 그 하한으로 clamp.
  useEffect(() => {
    const viewport = getWindowViewport();
    const min = pipDefaultWidth(viewport);
    const saved = getPipWidth();
    setWidth(saved ? clampPipWidth(saved, viewport, min) : min);
  }, []);

  // 테두리 드래그 리사이즈 — 가로폭만 조정(공유화면 16:9가 width에 따라 스케일).
  // anchorRight=true(좌측 핸들)면 우측 모서리 고정, false(우측 핸들)면 좌측 고정.
  const resizeRef = useRef<{ startX: number; startWidth: number; rightEdge: number; anchorRight: boolean } | null>(null);
  const pendingWidthRef = useRef<number | null>(null);

  function onResizeDown(e: React.PointerEvent<HTMLDivElement>, anchorRight: boolean) {
    e.stopPropagation();
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    resizeRef.current = { startX: e.clientX, startWidth: rect.width, rightEdge: rect.right, anchorRight };
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
  }

  function onResizeMove(e: React.PointerEvent<HTMLDivElement>) {
    const rs = resizeRef.current;
    if (!rs) return;
    // 버튼이 안 눌린 채 move = pointerup 누락으로 남은 stale 상태(hover) → 정리하고 중단.
    // (re-render로 pointer capture가 풀려 up이 다른 요소에서 발생하면 resizeRef가 안 비워질 수 있음)
    if (e.buttons === 0) {
      resizeRef.current = null;
      setIsDragging(false);
      return;
    }
    e.stopPropagation();
    const dx = e.clientX - rs.startX;
    const viewport = getWindowViewport();
    const min = pipDefaultWidth(viewport);
    const newWidth = clampPipWidth(rs.anchorRight ? rs.startWidth - dx : rs.startWidth + dx, viewport, min);
    pendingWidthRef.current = newWidth;
    setWidth(newWidth);
    if (rs.anchorRight) {
      setPosition((prev) => prev ? { x: rs.rightEdge - newWidth, y: prev.y } : prev);
    }
  }

  function onResizeUp(e: React.PointerEvent<HTMLDivElement>) {
    const rs = resizeRef.current;
    resizeRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* 캡처 안 됐을 수도 */ }
    if (!rs) return;
    setIsDragging(false);
    if (pendingWidthRef.current != null) savePipWidth(pendingWidthRef.current);
    if (position) savePipPosition(position);
  }

  // 초기 위치 복원: 저장값 → 우측 하단 fallback
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const saved = getPipPosition();
    const viewport = getWindowViewport();
    if (saved) {
      setPosition(clampPipPosition(saved, w, h, viewport));
      return;
    }
    setPosition(getPipDefaultPosition(w, h, viewport));
  }, []);

  // 창 리사이즈 시 PiP가 viewport 밖으로 안 나가도록 보정
  useEffect(() => {
    function onResize() {
      const el = containerRef.current;
      if (!el) return;
      setPosition((prev) => prev ? clampPipPosition(prev, el.offsetWidth, el.offsetHeight, getWindowViewport()) : prev);
    }
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // 화면공유 트랙이 비동기 mount되면 PiP element height가 늘어남 → 이전 default position이 viewport 밖으로
  // 넘어가는 케이스를 ResizeObserver로 보정. mount/unmount, OFF↔ON 등 모든 height 변화 자동 처리.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      setPosition((prev) => prev ? clampPipPosition(prev, el.offsetWidth, el.offsetHeight, getWindowViewport()) : prev);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    // 좌클릭/터치만 허용
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
    (e.currentTarget).setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const ds = dragRef.current;
    if (!ds) return;
    // 버튼 안 눌린 채 move = pointerup 누락으로 남은 stale 상태(hover) → 정리하고 중단.
    if (e.buttons === 0) {
      dragRef.current = null;
      if (ds.moved) setIsDragging(false);
      return;
    }
    const dx = e.clientX - ds.startX;
    const dy = e.clientY - ds.startY;
    if (!ds.moved && !exceedsDragThreshold(dx, dy)) return;
    if (!ds.moved) {
      ds.moved = true;
      setIsDragging(true);
    }
    const el = containerRef.current;
    if (!el) return;
    setPosition(clampPipPosition({ x: ds.originX + dx, y: ds.originY + dy }, el.offsetWidth, el.offsetHeight, getWindowViewport()));
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const ds = dragRef.current;
    dragRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* 캡처 안 됐을 수도 */ }
    if (ds?.moved) {
      setIsDragging(false);
      if (position) savePipPosition(position);
    }
  }

  // 위치 결정 — 초기 측정 전엔 우측 하단 default. 모바일은 하단 탭바(md:hidden) + safe-area-inset 회피용으로
  // bottom을 더 올린 calc 값 사용.
  const positioned = position
    ? { left: position.x, top: position.y }
    : { right: 16, bottom: 'max(80px, calc(env(safe-area-inset-bottom) + 64px))' };

  return (
    <div
      ref={containerRef}
      className={`fixed z-[45] w-48 select-none overflow-hidden rounded-lg border border-border dark:border-orange-500/40 bg-popover shadow-2xl sm:w-80 ${
        isDragging ? 'shadow-[0_20px_60px_-15px_rgba(0,0,0,0.6)] ring-2 ring-orange-500/40' : ''
      }`}
      style={width ? { ...positioned, width } : positioned}
    >
      {/* 메인 영상 = 드래그 이동 핸들.
          - 화면공유 활성: 공유화면을 메인(16:9)으로, 본인 카메라는 우하단 고정 크기 썸네일(overlay)로.
            테두리 리사이즈는 PiP width만 바꾸므로 공유화면만 스케일되고 썸네일은 고정 px라 안 커짐.
          - 화면공유 없음: 본인 카메라가 메인. */}
      {activeShareRef && activeShareRef.publication ? (
        <div
          role="button"
          aria-label="화면공유 PiP 드래그 핸들"
          className={`relative w-full bg-black ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          style={{ aspectRatio: '16 / 9', touchAction: 'none' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <VideoTrack
            trackRef={{
              participant: activeShareRef.participant,
              publication: activeShareRef.publication,
              source: activeShareRef.source,
            }}
            className="h-full w-full object-contain"
          />
          <div className="pointer-events-none absolute left-2 top-2 flex items-center rounded-full bg-black/60 px-2 py-0.5">
            <span className="text-[10px] text-white">화면공유</span>
          </div>
          {/* 본인 카메라 — 고정 크기(w-28) 썸네일. 리사이즈 시 스케일되지 않음. */}
          <div className="pointer-events-none absolute bottom-2 right-2 w-28 overflow-hidden rounded-md border border-zinc-600/60 bg-zinc-900 shadow-lg" style={{ aspectRatio: '16 / 9' }}>
            {camTrack?.track && !isCamOff ? (
              // 본인 카메라는 셀카처럼 좌우반전(미러) — 강의 본인 타일·CameraPiP과 동일.
              <VideoTrack
                trackRef={{ participant: localParticipant, publication: camTrack, source: Track.Source.Camera }}
                className="h-full w-full object-cover -scale-x-100"
              />
            ) : (
              <div className="flex h-full items-center justify-center">
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-zinc-700 text-xs font-bold text-zinc-300">
                  {localParticipant.name?.charAt(0) ?? '?'}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div
          ref={camContainerRef}
          role="button"
          aria-label="PiP 드래그 핸들"
          className={`relative bg-zinc-800 ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          style={{ aspectRatio: '16 / 9', touchAction: 'none' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          {camTrack?.track && !isCamOff ? (
            // 본인 카메라는 셀카처럼 좌우반전(미러) — 강의 본인 타일·CameraPiP과 동일.
            <VideoTrack
              trackRef={{ participant: localParticipant, publication: camTrack, source: Track.Source.Camera }}
              className="h-full w-full object-cover -scale-x-100"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-zinc-500">
              <div className="text-center">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-zinc-700 text-2xl font-bold text-zinc-300">
                  {localParticipant.name?.charAt(0) ?? '?'}
                </div>
                <div className="mt-2 text-xs">{participants.length}명 참여 중</div>
              </div>
            </div>
          )}
          {/* 비디오가 미러라 얼굴 박스도 미러 정렬. */}
          <FaceOverlay state={faceState} mirrored />
        </div>
      )}

      {/* 테두리 리사이즈 핸들 — 좌/우 테두리 + 하단 모서리. 가로폭만 조정해 공유화면만 스케일.
          드래그-이동(메인 영상)과 충돌 없게 stopPropagation. */}
      <div className="absolute inset-y-0 right-0 z-20 w-2.5 cursor-ew-resize" style={{ touchAction: 'none' }} role="separator" aria-label="크기 조절 (오른쪽 테두리)" onPointerDown={(e) => onResizeDown(e, false)} onPointerMove={onResizeMove} onPointerUp={onResizeUp} onPointerCancel={onResizeUp} />
      <div className="absolute inset-y-0 left-0 z-20 w-2.5 cursor-ew-resize" style={{ touchAction: 'none' }} role="separator" aria-label="크기 조절 (왼쪽 테두리)" onPointerDown={(e) => onResizeDown(e, true)} onPointerMove={onResizeMove} onPointerUp={onResizeUp} onPointerCancel={onResizeUp} />
      <div className="absolute bottom-0 right-0 z-20 h-3.5 w-3.5 cursor-nwse-resize" style={{ touchAction: 'none' }} aria-hidden onPointerDown={(e) => onResizeDown(e, false)} onPointerMove={onResizeMove} onPointerUp={onResizeUp} onPointerCancel={onResizeUp} />
      <div className="absolute bottom-0 left-0 z-20 h-3.5 w-3.5 cursor-nesw-resize" style={{ touchAction: 'none' }} aria-hidden onPointerDown={(e) => onResizeDown(e, true)} onPointerMove={onResizeMove} onPointerUp={onResizeUp} onPointerCancel={onResizeUp} />

      <div className="flex items-center justify-between px-3 py-2">
        {/* 모바일(192px)에선 텍스트+버튼4개가 넘쳐 접두어 숨김, 데스크톱(320px)에선 전체 표기. */}
        <div className="min-w-0 truncate text-xs text-muted-foreground"><span className="hidden sm:inline">강의 참여중 </span>{participants.length}명</div>
        <div className="flex gap-1">
          <button
            onClick={() => { void handlePipToggleMic(); }}
            className={`flex items-center justify-center rounded p-1.5 ${isMuted ? 'bg-red-600 text-white' : 'bg-control text-muted-foreground hover:bg-control-strong hover:text-foreground-strong dark:text-hover-foreground dark:hover:text-hover-foreground'}`}
            title={isMuted ? '마이크 켜기' : '마이크 끄기'}
          >
            {isMuted ? <MicOff size={14} /> : <Mic size={14} />}
          </button>
          <button
            onClick={() => { void handlePipToggleCam(); }}
            className={`flex items-center justify-center rounded p-1.5 ${isCamOff ? 'bg-control text-muted-foreground' : 'bg-control text-muted-foreground hover:bg-control-strong hover:text-foreground-strong dark:text-hover-foreground dark:hover:text-hover-foreground'}`}
            title={isCamOff ? '카메라 켜기' : '카메라 끄기'}
          >
            {isCamOff ? <VideoOff size={14} /> : <VideoIcon size={14} />}
          </button>
          <button onClick={onMaximize} className="flex items-center justify-center rounded bg-control p-1.5 text-muted-foreground hover:bg-control-strong hover:text-foreground-strong dark:text-hover-foreground dark:hover:text-hover-foreground" title="전체화면">
            <Maximize2 size={14} />
          </button>
          <button onClick={() => setConfirmLeave(true)} className="flex items-center justify-center rounded bg-red-600 p-1.5 text-white hover:bg-red-500" title="퇴장">
            <X size={14} />
          </button>
        </div>
      </div>
      {confirmLeave && (
        <ConfirmDialog
          message="강의에서 나가시겠습니까?"
          confirmLabel="나가기"
          onConfirm={() => { setConfirmLeave(false); onClose(); }}
          onCancel={() => setConfirmLeave(false)}
        />
      )}
    </div>
  );
}

function ConnectionBanner() {
  const state = useConnectionState();
  const info = getConnectionBannerInfo(state);
  if (!info) return null;
  const colorClass = info.isError ? 'bg-red-500/90 text-white' : 'bg-amber-500/90 text-zinc-900';
  return (
    <div role="status" aria-live="polite" className="flex justify-center px-4 py-1.5">
      <span className={`rounded-full ${colorClass} px-4 py-1.5 text-xs font-medium shadow-lg`}>
        {info.message}
      </span>
    </div>
  );
}

export function VideoRoom({ token, serverUrl, mode, onDisconnect, onToggleMode, showRecording, canViewAttendance, canCallAbsent, classId, roomName, lectureMode = 'publisher', onSwitchToPublisher, onNavigateDm, recordingActive, isModerator, aiSummaryEnabled, chatOpen, onToggleChat, onCloseChat }: VideoRoomProps) {
  const [permissionError, setPermissionError] = useState<string | null>(null);

  function handleError(err: Error) {
    if (screenShareToggleInFlight) return; // 화면공유 picker 취소를 권한 오류로 오인 방지
    const message = getMediaPermissionMessageFromError(err);
    if (message) setPermissionError(message);
  }

  const ms = getMediaSettings();

  // 데스크톱 셸: 통화 중엔 디스플레이 슬립 차단. 웹에선 isDesktop()=false라 no-op.
  // 뷰를 어떻게 닫든(언마운트 포함) 항상 blocker가 해제되도록 cleanup에서도 해제.
  useEffect(() => {
    return () => {
      if (isDesktop()) setCallActive(false);
    };
  }, []);

  return (
    <LiveKitRoom
      token={token}
      serverUrl={serverUrl}
      connect={true}
      onConnected={() => { if (isDesktop()) setCallActive(true); }}
      onDisconnected={(reason?: DisconnectReason) => {
        if (isDesktop()) setCallActive(false);
        // ROOM_DELETED(강의 종료)는 FullRoomBody의 RoomEvent.Disconnected 핸들러가 단독 처리:
        // "강의가 종료되었습니다" 오버레이를 2.5초 보여준 뒤 onDisconnect('ended')를 호출한다.
        // 여기서 즉시 onDisconnect를 부르면 VideoRoom이 언마운트돼 그 오버레이가 렌더되지 않으므로
        // ROOM_DELETED는 early return(오버레이 선점 방지).
        // CLIENT_INITIATED(나가기 버튼)는 정상 퇴장 — 'lost' 배너 미표시.
        if (reason === DisconnectReason.ROOM_DELETED) return;
        const lost = reason != null && reason !== DisconnectReason.CLIENT_INITIATED;
        onDisconnect(lost ? 'lost' : undefined);
      }}
      onError={handleError}
      onMediaDeviceFailure={(failure) => {
        if (screenShareToggleInFlight) return; // 화면공유 picker 취소를 권한 오류로 오인 방지
        const message = getMediaPermissionMessageFromFailure(failure);
        if (message) setPermissionError(message);
      }}
      options={{
        // echoCancellation·noiseSuppression은 항상 ON. AGC는 노트북 마이크 화이트 노이즈 증폭 원인이라
        // 사용자 설정 default OFF — 음량 부족 시 MediaSettings에서 켜기.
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
      className={mode === 'full' ? 'relative flex h-full flex-col' : ''}
    >
      {/* RoomAudioRenderer는 mode와 무관하게 항상 mount — 채팅 탭으로 전환해도 오디오 재생 유지 */}
      <RoomAudioRenderer />
      {/* 자동 캡쳐용 — LiveKit local camera track을 camera store에 push. 강의는 라우트 클래스로 귀속. */}
      <RoomCameraSync classId={classId} />
      {/* Document PiP(TASK-6190) — 탭 전환 시 OS 레벨 PiP 자동 노출(Chrome/Edge). 미지원 시 no-op. */}
      <VideoDocPiP onLeave={onDisconnect} />
      {/* STT — 녹화 활성 코스라면 전원 마운트, 마이크 ON일 때만 Daglo로 직결 송신(화자별 구분).
          docs/stt-multi-speaker.md §4. NEXT_PUBLIC_STT_ENABLED=true일 때만 실제 동작. */}
      <SttBridge
        classId={classId}
        roomName={roomName}
        recordingActive={!!recordingActive && aiSummaryEnabled !== false}
        isModerator={!!isModerator}
      />

      {mode === 'full' && (
        <FullRoomBody
          onDisconnect={onDisconnect}
          showRecording={showRecording}
          canViewAttendance={canViewAttendance}
          canCallAbsent={canCallAbsent}
          classId={classId}
          roomName={roomName}
          permissionError={permissionError}
          onClearPermissionError={() => setPermissionError(null)}
          lectureMode={lectureMode}
          onSwitchToPublisher={onSwitchToPublisher}
          onNavigateDm={onNavigateDm}
          chatOpen={chatOpen}
          onToggleChat={onToggleChat}
          onCloseChat={onCloseChat}
        />
      )}
      {mode === 'pip' && (
        // 모바일·데스크톱 모두 플로팅 PiP(카메라 PiP와 동일). 이전 모바일 통화 바(MobileCallBar)는 제거.
        <PiPView
          onMaximize={() => onToggleMode?.()}
          onClose={onDisconnect}
        />
      )}
    </LiveKitRoom>
  );
}
