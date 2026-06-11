'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { safeSessionStorage } from '@/lib/storage';
import { createPortal } from 'react-dom';
import { Track, ParticipantEvent, RoomEvent } from 'livekit-client';
import type { LocalAudioTrack } from 'livekit-client';
import { Mic, MicOff, Video, VideoOff, MonitorUp, MonitorOff, Settings, PhoneOff, Headphones, HeadphoneOff } from 'lucide-react';
import { useLocalParticipant, useRoomContext } from '@livekit/components-react';
import { clampVolume } from './_lib';
import { MediaSettingsModal } from '@/components/ui/MediaSettingsModal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/components/ui/Toast';
import { applyNoiseSuppression, getMediaSettings, saveMediaSettings } from '@/lib/media-settings';
import { DeviceDropdown } from './DeviceDropdown';
import { useCameraStore } from '@/features/camera/store';

export function VoiceControlBar({ onLeave }: { onLeave: () => void }) {
  const { localParticipant } = useLocalParticipant();
  const room = useRoomContext();
  const { toast } = useToast();
  const pathname = usePathname();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [deafened, setDeafened] = useState(false);
  const micBeforeDeafenRef = useRef(false);

  // NOTE: deafen 해제 시 모든 원격을 1.0으로 되돌리므로, 타일별로 조정한 개별 볼륨은 초기화된다(POC 허용).
  function applyRemoteVolume(vol: number) {
    room.remoteParticipants.forEach((rp) => rp.setVolume(clampVolume(vol)));
  }
  function toggleDeafen() {
    setDeafened((prev) => {
      const next = !prev;
      if (next) {
        micBeforeDeafenRef.current = localParticipant.isMicrophoneEnabled;
        void localParticipant.setMicrophoneEnabled(false);
        applyRemoteVolume(0);
      } else {
        applyRemoteVolume(1);
        if (micBeforeDeafenRef.current) void localParticipant.setMicrophoneEnabled(true);
      }
      return next;
    });
  }

  useEffect(() => {
    if (!deafened) return;
    const onConnected = () => applyRemoteVolume(0);
    room.on(RoomEvent.ParticipantConnected, onConnected);
    return () => { room.off(RoomEvent.ParticipantConnected, onConnected); };
  }, [deafened, room]);

  const isMicOn = localParticipant.isMicrophoneEnabled;
  const isCamOn = localParticipant.isCameraEnabled;
  const isScreenOn = localParticipant.isScreenShareEnabled;

  async function handleToggleMic() {
    try {
      await localParticipant.setMicrophoneEnabled(!isMicOn);
    } catch {
      toast('마이크 전환에 실패했습니다. 장치 권한을 확인하세요.', 'error');
    }
  }
  async function handleToggleCam() {
    const next = !isCamOn;
    try {
      await localParticipant.setCameraEnabled(next);
      useCameraStore.getState().setRoomCameraOn(next);
    } catch {
      toast('카메라 전환에 실패했습니다. 장치 권한을 확인하세요.', 'error');
    }
  }
  async function handleToggleScreen() {
    try {
      await localParticipant.setScreenShareEnabled(!isScreenOn);
    } catch {
      toast('화면 공유 전환에 실패했습니다.', 'error');
    }
  }

  // 탭 전환(음성↔강의 등)으로 ChatPanel이 remount되면 vc-controls-slot 노드가 새로 생긴다.
  // 마운트 1회만 잡으면 옛(떼어진) 노드에 portal되어 컨트롤바가 사라지므로, 경로 변경마다 재취득.
  // 데스크톱 리로드 시 useIsDesktop이 false→true로 뒤집히며 #vc-controls-slot-main이 마운트되는데
  // pathname 변화가 없으므로 vc-grid-slot-changed 이벤트도 함께 구독해 슬롯을 재취득한다.
  useEffect(() => {
    const find = () => setSlot(document.getElementById('vc-controls-slot-main') ?? document.getElementById('vc-controls-slot'));
    find();
    // 방어적 재시도 — #vc-controls-slot-main이 같은 커밋에 마운트 안 되는 복귀 케이스 대비(그리드와 동일).
    const t = setTimeout(find, 0);
    window.addEventListener('vc-grid-slot-changed', find);
    return () => { clearTimeout(t); window.removeEventListener('vc-grid-slot-changed', find); };
  }, [pathname]);

  const toastRef = useRef(toast); toastRef.current = toast;
  useEffect(() => {
    try {
      if (safeSessionStorage.getItem('campfire:mic-off-hint')) return;
      toastRef.current('마이크가 꺼진 채로 입장했습니다. 발언하려면 마이크 버튼을 켜주세요.', 'info');
      safeSessionStorage.setItem('campfire:mic-off-hint', '1');
    } catch { /* private mode */ }
  }, []);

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

  if (!slot) return null;

  return createPortal(
    <>
    <div className="pointer-events-auto flex flex-nowrap items-center gap-1.5 max-w-[calc(100vw-1rem)] overflow-x-auto rounded-full border border-border-strong bg-surface-panel/95 px-2 py-1.5 shadow-xl backdrop-blur">
      <div className={`flex items-center rounded-full ${isMicOn ? 'bg-control' : 'bg-red-600/80'}`}>
        <button onClick={() => { void handleToggleMic(); }} className={`flex items-center gap-1.5 py-2 pl-3.5 pr-1 text-[13px] font-medium ${isMicOn ? 'text-foreground-strong' : 'text-white'}`} aria-label={isMicOn ? '마이크 끄기' : '마이크 켜기'}>
          {isMicOn ? <Mic size={15} /> : <MicOff size={15} />}<span className="hidden lg:inline">{isMicOn ? '마이크' : '음소거'}</span>
        </button>
        <div className="h-4 w-px bg-control-strong/40" />
        <DeviceDropdown kind="audioinput" participant={localParticipant} />
      </div>
      <div className={`flex items-center rounded-full ${isCamOn ? 'bg-control' : 'bg-control/50'}`}>
        <button onClick={() => { void handleToggleCam(); }} className={`flex items-center gap-1.5 py-2 pl-3.5 pr-1 text-[13px] font-medium ${isCamOn ? 'text-foreground-strong' : 'text-muted-foreground'}`} aria-label={isCamOn ? '카메라 끄기' : '카메라 켜기'}>
          {isCamOn ? <Video size={15} /> : <VideoOff size={15} />}<span className="hidden lg:inline">{isCamOn ? '카메라' : '카메라 끔'}</span>
        </button>
        <div className="h-4 w-px bg-control-strong/40" />
        <DeviceDropdown kind="videoinput" participant={localParticipant} />
      </div>
      <button onClick={() => { void handleToggleScreen(); }} aria-label={isScreenOn ? '화면 공유 중지' : '화면 공유 시작'}
        className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-medium ${isScreenOn ? 'bg-blue-600 text-white hover:bg-blue-500' : 'bg-control/50 text-muted-foreground hover:bg-control-strong hover:text-foreground-strong'}`}>
        {isScreenOn ? <MonitorOff size={15} /> : <MonitorUp size={15} />}<span className="hidden lg:inline">{isScreenOn ? '공유 중지' : '화면 공유'}</span>
      </button>
      <button onClick={toggleDeafen} aria-label={deafened ? '소리 켜기' : '소리 끄기'} title={deafened ? '소리 켜기' : '소리 끄기(Deafen)'}
        className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-medium ${deafened ? 'bg-red-600/80 text-white' : 'bg-control/50 text-muted-foreground hover:bg-control-strong hover:text-foreground-strong'}`}>
        {deafened ? <HeadphoneOff size={15} /> : <Headphones size={15} />}<span className="hidden lg:inline">{deafened ? '소리 꺼짐' : '소리'}</span>
      </button>
      <button onClick={() => setSettingsOpen(true)} aria-label="설정" className="flex items-center gap-1.5 rounded-full bg-control/50 px-3.5 py-2 text-[13px] font-medium text-muted-foreground hover:bg-control-strong hover:text-foreground-strong">
        <Settings size={15} /><span className="hidden lg:inline">설정</span>
      </button>
      <button onClick={() => setConfirmLeave(true)} aria-label="퇴장" className="flex items-center gap-1.5 rounded-full bg-red-600 px-3.5 py-2 text-[13px] font-medium text-white hover:bg-red-500">
        <PhoneOff size={15} /><span className="hidden lg:inline">퇴장</span>
      </button>
      <MediaSettingsModal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} cameraOptional />
    </div>
    {confirmLeave && (
      <ConfirmDialog
        message="화상 채널에서 나가시겠습니까?"
        confirmLabel="나가기"
        onConfirm={() => { setConfirmLeave(false); onLeave(); }}
        onCancel={() => setConfirmLeave(false)}
      />
    )}
    </>,
    slot,
  );
}
