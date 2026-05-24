'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  LiveKitRoom,
  ParticipantTile,
  RoomAudioRenderer,
  useTracks,
  useParticipants,
  useLocalParticipant,
} from '@livekit/components-react';
import { Track, ParticipantEvent } from 'livekit-client';
import type { LocalAudioTrack } from 'livekit-client';
import { Mic, MicOff, Video, VideoOff, MonitorUp, MonitorOff, ChevronDown, Settings, Maximize2 } from 'lucide-react';
import '@livekit/components-styles';
import { MediaSettingsModal } from '@/components/ui/MediaSettingsModal';
import { RoomCameraSync } from '@/features/camera/components/RoomCameraSync';
import { useToast } from '@/components/ui/Toast';
import { applyNoiseSuppression, getMediaSettings, saveMediaSettings } from '@/lib/media-settings';
import {
  buildParticipantStatesKey,
  mapVoiceParticipantStates,
  getDeviceFallbackLabel,
  filterEnumeratedDevices,
  pickFocusedScreenShare,
} from './_lib';

export type { VoiceParticipantState } from './_lib';

interface VoiceRoomProps {
  token: string;
  serverUrl: string;
  onLeave: () => void;
  showRecording?: boolean;
  classId?: string;
}

function VoiceParticipants() {
  // 우측 패널 그리드에는 카메라 영상만. 화면 공유는 메인 영역 ScreenShareStage로 분리한다.
  const tracks = useTracks(
    [{ source: Track.Source.Camera, withPlaceholder: true }],
    { onlySubscribed: false },
  );

  return (
    <div className="flex-1 overflow-y-auto p-2">
      {/* 2컬럼 그리드(좁은 우측 패널 기준) — row는 참가자 수에 맞춰 자동, 각 타일은 16:9 유지 */}
      <div className="grid grid-cols-2 gap-2">
        {tracks.map((tr, i) => (
          <div key={`${tr.participant.identity}-${tr.source}-${i}`} className="aspect-video">
            <ParticipantTile trackRef={tr} className="!h-full !w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** 화면공유 더블클릭 시 video(없으면 컨테이너)를 브라우저 fullscreen으로 — 강의룸과 동일 방식. */
async function toggleScreenShareFullscreen(container: HTMLElement | null): Promise<void> {
  if (!container) return;
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    const target = container.querySelector('video') ?? container;
    if (target.requestFullscreen) await target.requestFullscreen();
  } catch (err) {
    console.warn('[fullscreen] toggle failed', err);
  }
}

/**
 * 화면 공유 스테이지 — 메인(채팅) 영역의 #vc-share-slot으로 portal 렌더.
 * - 공유 1개 이상이면 가장 최근(또는 사용자가 고른) 공유를 크게, 여러 개면 하단 썸네일 스트립.
 * - 큰 화면 더블클릭/버튼 → 브라우저 전체화면(강의룸 일관).
 * - 공유 수 변화 시 voice-screenshare-changed 이벤트로 AppShell에 분할 on/off 신호.
 */
function ScreenShareStage() {
  const shareTracks = useTracks(
    [{ source: Track.Source.ScreenShare, withPlaceholder: false }],
    { onlySubscribed: true },
  );
  const sids = shareTracks.map((t) => t.publication?.trackSid ?? t.participant.identity);
  const sidKey = sids.join(',');

  const [focused, setFocused] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  // portal 대상 슬롯은 AppShell이 그린다. 마운트/공유 변화 시 조회.
  useEffect(() => {
    setSlot(document.getElementById('vc-share-slot'));
  }, [sidKey]);

  // 공유 수 변화를 AppShell에 알림(분할 레이아웃 on/off).
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('voice-screenshare-changed', { detail: { count: sids.length } }));
  }, [sidKey]);

  // 포커스 대상 자동 결정(최근 공유 우선, 사용자가 고른 화면은 유지).
  const focusedSid = pickFocusedScreenShare(sids, focused);
  useEffect(() => {
    if (focusedSid !== focused) setFocused(focusedSid);
  }, [focusedSid, focused]);

  if (!slot || shareTracks.length === 0) return null;

  const focusedTrack = shareTracks.find(
    (t) => (t.publication?.trackSid ?? t.participant.identity) === focusedSid,
  ) ?? shareTracks[shareTracks.length - 1]!;

  return createPortal(
    <div className="flex h-full flex-col bg-[#1a1b1e]">
      {/* 큰 화면 */}
      <div
        ref={stageRef}
        className="group/stage relative min-h-0 flex-1 cursor-pointer"
        onDoubleClick={() => void toggleScreenShareFullscreen(stageRef.current)}
        title="더블클릭하여 전체화면 (ESC로 해제)"
      >
        <ParticipantTile trackRef={focusedTrack} className="!h-full !w-full" />
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); void toggleScreenShareFullscreen(stageRef.current); }}
          className="absolute right-2 top-2 rounded-md bg-black/50 p-1.5 text-white opacity-0 transition-opacity hover:bg-black/70 group-hover/stage:opacity-100"
          title="전체화면"
          aria-label="전체화면"
        >
          <Maximize2 size={16} />
        </button>
      </div>
      {/* 썸네일 스트립 — 공유 2개 이상일 때만 */}
      {shareTracks.length > 1 && (
        <div className="flex shrink-0 gap-2 overflow-x-auto border-t border-[#202225] p-2">
          {shareTracks.map((tr, i) => {
            const sid = tr.publication?.trackSid ?? tr.participant.identity;
            const isFocused = sid === focusedSid;
            return (
              <button
                key={`${sid}-${i}`}
                type="button"
                onClick={() => setFocused(sid)}
                className={`aspect-video h-16 shrink-0 overflow-hidden rounded-md transition-shadow ${isFocused ? 'ring-2 ring-green-500' : 'opacity-70 hover:opacity-100'}`}
                title={tr.participant.name || tr.participant.identity}
              >
                <ParticipantTile trackRef={tr} className="!h-full !w-full" />
              </button>
            );
          })}
        </div>
      )}
    </div>,
    slot,
  );
}

function ParticipantStateMonitor() {
  const participants = useParticipants();
  const stateKey = buildParticipantStatesKey(participants);

  useEffect(() => {
    const states = mapVoiceParticipantStates(participants);
    window.dispatchEvent(new CustomEvent('voice-participant-states', { detail: states }));
  }, [stateKey]);

  return null;
}

/**
 * LiveKit 참가자의 입장/퇴장만 감지 (mute/speaking 변화는 무시) → 사이드바 즉시 refetch.
 * webhook과 socket 이벤트 사이의 race 또는 누락 케이스에서 ground truth 보강.
 */
function ParticipantPresenceMonitor() {
  const participants = useParticipants();
  const presenceKey = participants.map((p) => p.identity).sort().join(',');

  useEffect(() => {
    window.dispatchEvent(new Event('voice-room-presence-changed'));
  }, [presenceKey]);

  return null;
}

/** 장비 선택 드롭다운 */
function DeviceDropdown({ kind, participant }: { kind: MediaDeviceKind; participant: ReturnType<typeof useLocalParticipant>['localParticipant'] }) {
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => {
    if (!open) return;
    if (!navigator.mediaDevices?.enumerateDevices) {
      setDevices([]);
      return;
    }
    navigator.mediaDevices.enumerateDevices().then((all) => {
      setDevices(filterEnumeratedDevices(all, kind));
    }).catch(() => setDevices([]));
  }, [open, kind]);

  async function selectDevice(deviceId: string) {
    if (kind === 'audioinput') {
      await participant.setMicrophoneEnabled(true);
      const pub = participant.getTrackPublication(Track.Source.Microphone);
      if (pub?.track) await pub.track.setDeviceId(deviceId);
    } else if (kind === 'videoinput') {
      await participant.setCameraEnabled(true);
      const pub = participant.getTrackPublication(Track.Source.Camera);
      if (pub?.track) await pub.track.setDeviceId(deviceId);
    }
    setOpen(false);
  }

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="rounded-r-full p-2 text-zinc-400 hover:text-white transition-colors"
      >
        <ChevronDown size={14} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute bottom-full right-0 mb-2 z-50 w-64 rounded-lg border border-zinc-700 bg-zinc-800 py-1 shadow-xl">
            <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              {kind === 'audioinput' ? '마이크 선택' : '카메라 선택'}
            </div>
            {devices.length === 0 && (
              <div className="px-3 py-2 text-xs text-zinc-500">장비를 찾을 수 없습니다</div>
            )}
            {devices.map((d) => (
              <button
                key={d.deviceId}
                onClick={() => selectDevice(d.deviceId)}
                className="w-full truncate px-3 py-2 text-left text-xs text-zinc-300 hover:bg-zinc-700"
              >
                {d.label || getDeviceFallbackLabel(kind, d.deviceId)}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** 커스텀 컨트롤바 — 강사 수동 녹화 UI는 정책상 제거(spec 2026-05-06-auto-recording).
 *  자동 녹화는 화상 탭(class-{classId}) 룸에서만 적용되며, 음성 채널은 미녹화 정책. */
function CustomControlBar() {
  const { localParticipant } = useLocalParticipant();
  const { toast } = useToast();

  const isMicOn = localParticipant.isMicrophoneEnabled;
  const isCamOn = localParticipant.isCameraEnabled;
  const isScreenOn = localParticipant.isScreenShareEnabled;

  const [settingsOpen, setSettingsOpen] = useState(false);

  // 입장 시 마이크 default OFF — 사용자가 모르고 못 들리는 채 발언 방지용 hint (세션 1회).
  const toastRef = useRef(toast);
  toastRef.current = toast;
  useEffect(() => {
    try {
      if (sessionStorage.getItem('campfire:mic-off-hint')) return;
      toastRef.current('마이크가 꺼진 채로 입장했습니다. 발언하려면 마이크 버튼을 켜주세요.', 'info');
      sessionStorage.setItem('campfire:mic-off-hint', '1');
    } catch { /* private mode */ }
  }, []);

  // 마이크 트랙 publish 시 노이즈 캔슬레이션 자동 적용 (실패 시 영속 OFF)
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

  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5 border-t border-[#202225] bg-[#2c2e35] px-2 sm:px-4 py-2 sm:py-2.5">
      {/* 마이크 */}
      <div className={`flex items-center rounded-full transition-colors ${isMicOn ? 'bg-zinc-700' : 'bg-red-600/80'}`}>
        <button
          onClick={() => localParticipant.setMicrophoneEnabled(!isMicOn)}
          className="flex items-center gap-1.5 py-2 pl-3.5 pr-1 text-[13px] font-medium text-white"
          aria-label={isMicOn ? '마이크 끄기' : '마이크 켜기'}
        >
          {isMicOn ? <Mic size={15} /> : <MicOff size={15} />}
          <span className="hidden sm:inline">{isMicOn ? '마이크' : '음소거'}</span>
        </button>
        <div className="h-4 w-px bg-zinc-600/40" />
        <DeviceDropdown kind="audioinput" participant={localParticipant} />
      </div>

      {/* 카메라 */}
      <div className={`flex items-center rounded-full transition-colors ${isCamOn ? 'bg-zinc-700' : 'bg-zinc-700/50'}`}>
        <button
          onClick={() => localParticipant.setCameraEnabled(!isCamOn)}
          className={`flex items-center gap-1.5 py-2 pl-3.5 pr-1 text-[13px] font-medium ${isCamOn ? 'text-white' : 'text-zinc-400'}`}
          aria-label={isCamOn ? '카메라 끄기' : '카메라 켜기'}
        >
          {isCamOn ? <Video size={15} /> : <VideoOff size={15} />}
          <span className="hidden sm:inline">{isCamOn ? '카메라' : '카메라 끔'}</span>
        </button>
        <div className="h-4 w-px bg-zinc-600/40" />
        <DeviceDropdown kind="videoinput" participant={localParticipant} />
      </div>

      {/* 화면 공유 */}
      <button
        onClick={() => localParticipant.setScreenShareEnabled(!isScreenOn)}
        aria-label={isScreenOn ? '화면 공유 중지' : '화면 공유 시작'}
        className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-medium transition-colors ${
          isScreenOn
            ? 'bg-blue-600 text-white hover:bg-blue-500'
            : 'bg-zinc-700/50 text-zinc-400 hover:bg-zinc-600 hover:text-white'
        }`}
      >
        {isScreenOn ? <MonitorOff size={15} /> : <MonitorUp size={15} />}
        <span className="hidden sm:inline">{isScreenOn ? '공유 중지' : '화면 공유'}</span>
      </button>

      {/* 설정 */}
      <button
        onClick={() => setSettingsOpen(true)}
        aria-label="설정"
        className="flex items-center gap-1.5 rounded-full bg-zinc-700/50 px-3.5 py-2 text-[13px] font-medium text-zinc-400 transition-colors hover:bg-zinc-600 hover:text-white"
      >
        <Settings size={15} />
        <span className="hidden sm:inline">설정</span>
      </button>

      <MediaSettingsModal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} cameraOptional />
    </div>
  );
}

export function VoiceRoom({ token, serverUrl, onLeave }: VoiceRoomProps) {
  // showRecording / classId는 자동 녹화 도입(spec 2026-05-06-auto-recording) 이후
  // 음성 채널 미녹화 정책이라 내부에서 사용하지 않는다. 시그너처는 호출 site
  // 호환성을 위해 VoiceRoomProps에 그대로 유지.
  return (
    <LiveKitRoom
      token={token}
      serverUrl={serverUrl}
      connect={true}
      onDisconnected={onLeave}
      options={{
        // AGC는 노트북 화이트 노이즈 원인이라 사용자 설정 default OFF (MediaSettings에서 켤 수 있음).
        audioCaptureDefaults: {
          autoGainControl: getMediaSettings().autoGainControl,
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
      <VoiceParticipants />
      <CustomControlBar />
      <ScreenShareStage />
      <RoomAudioRenderer />
      <ParticipantPresenceMonitor />
      <ParticipantStateMonitor />
    </LiveKitRoom>
  );
}
