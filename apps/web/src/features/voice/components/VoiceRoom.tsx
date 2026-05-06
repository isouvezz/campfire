'use client';

import { useEffect, useState } from 'react';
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
import { Mic, MicOff, Video, VideoOff, MonitorUp, MonitorOff, ChevronDown, Settings } from 'lucide-react';
import '@livekit/components-styles';
import { MediaSettingsModal } from '@/components/ui/MediaSettingsModal';
import { applyNoiseSuppression, getMediaSettings, saveMediaSettings } from '@/lib/media-settings';

export interface VoiceParticipantState {
  identity: string;
  isMicrophoneEnabled: boolean;
  isSpeaking: boolean;
}

interface VoiceRoomProps {
  token: string;
  serverUrl: string;
  onLeave: () => void;
  showRecording?: boolean;
  classId?: string;
}

function VoiceParticipants() {
  // 그리드에는 영상 트랙만 (마이크는 RoomAudioRenderer가 처리)
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  );

  // 화면 공유 중인 트랙만 포함 (공유 안 하면 ScreenShare 트랙 제외)
  const filteredTracks = tracks.filter(
    (t) => t.source !== Track.Source.ScreenShare || t.publication?.isSubscribed,
  );

  return (
    <div className="flex-1 overflow-y-auto p-2">
      {/* 4컬럼 고정 그리드 — row는 참가자 수에 맞춰 자동, 각 타일은 16:9 유지 */}
      <div className="grid grid-cols-4 gap-2">
        {filteredTracks.map((tr, i) => (
          <div key={`${tr.participant.identity}-${tr.source}-${i}`} className="aspect-video">
            <ParticipantTile trackRef={tr} className="!h-full !w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

function ParticipantStateMonitor() {
  const participants = useParticipants();
  const stateKey = participants.map((p) => `${p.identity}:${p.isMicrophoneEnabled}:${p.isSpeaking}`).join('|');

  useEffect(() => {
    const states: VoiceParticipantState[] = participants.map((p) => ({
      identity: p.identity,
      isMicrophoneEnabled: p.isMicrophoneEnabled,
      isSpeaking: p.isSpeaking,
    }));
    window.dispatchEvent(new CustomEvent('voice-participant-states', { detail: states }));
  }, [stateKey]);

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
      setDevices(all.filter((d) => d.kind === kind && d.deviceId));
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
                {d.label || `${kind === 'audioinput' ? '마이크' : '카메라'} ${d.deviceId.slice(0, 8)}`}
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

  const isMicOn = localParticipant.isMicrophoneEnabled;
  const isCamOn = localParticipant.isCameraEnabled;
  const isScreenOn = localParticipant.isScreenShareEnabled;

  const [settingsOpen, setSettingsOpen] = useState(false);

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
        audioCaptureDefaults: { autoGainControl: true, echoCancellation: true, noiseSuppression: true },
      }}
      data-lk-theme="default"
      audio={true}
      video={false}
      className="flex h-full flex-col"
    >
      <VoiceParticipants />
      <CustomControlBar />
      <RoomAudioRenderer />
      <ParticipantStateMonitor />
    </LiveKitRoom>
  );
}
