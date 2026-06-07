'use client';
import { useState } from 'react';
import { Mic, MicOff, Video as VideoIcon, VideoOff, PhoneOff, Palette, Megaphone, LayoutGrid, ZoomOut, Headphones } from 'lucide-react';
import { useLocalParticipant } from '@livekit/components-react';
import { LoungeCharacterPicker } from './LoungeCharacterPicker';
import { isPowerUserLounge } from '../lib/role-utils';
import type { LoungeProfile } from '../hooks/useLoungeProfile';
import { DeviceDropdown } from '@/features/livekit/components/DeviceDropdown';

interface Props {
  onLeave: () => void;
  loungeRole?: string;
  profile: LoungeProfile;
  onProfileSave: (p: LoungeProfile) => Promise<void>;
  isSavingProfile?: boolean;
  megaphone: boolean;
  onMegaphoneToggle: () => void;
  birdseye: boolean;
  onBirdseyeToggle: () => void;
  /** T3: zoom out toggle */
  zoomedOut: boolean;
  onZoomOutToggle: () => void;
  /** T4: area listen mode toggle */
  areaListenMode: boolean;
  onAreaListenToggle: () => void;
}

export function LoungeControlBar({
  onLeave,
  loungeRole,
  profile,
  onProfileSave,
  isSavingProfile,
  megaphone,
  onMegaphoneToggle,
  birdseye,
  onBirdseyeToggle,
  zoomedOut,
  onZoomOutToggle,
  areaListenMode,
  onAreaListenToggle,
}: Props) {
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const [pickerOpen, setPickerOpen] = useState(false);

  let resolvedRole = loungeRole;
  if (!resolvedRole && localParticipant?.metadata) {
    try {
      const meta = JSON.parse(localParticipant.metadata) as { loungeRole?: string };
      resolvedRole = meta.loungeRole;
    } catch {
      // ignore
    }
  }
  const isPowerUser = isPowerUserLounge(resolvedRole);

  const isMicOn = isMicrophoneEnabled;
  const isCamOn = isCameraEnabled;

  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5 border-t border-border-strong bg-surface-panel px-2 sm:px-4 py-2.5 pb-[max(0.625rem,calc(env(safe-area-inset-bottom)+0.25rem))]">
      {/* 마이크 */}
      <div className={`flex items-center rounded-full transition-colors shrink-0 ${isMicOn ? 'bg-control' : 'bg-red-600/80'}`}>
        <button
          onClick={() => localParticipant.setMicrophoneEnabled(!isMicOn)}
          className={`flex items-center gap-1.5 py-2 pl-3 pr-3 sm:pl-3.5 sm:pr-1 text-[13px] font-medium ${isMicOn ? 'text-foreground-strong' : 'text-white'}`}
          aria-label={isMicOn ? '마이크 끄기' : '마이크 켜기'}
        >
          {isMicOn ? <Mic size={15} /> : <MicOff size={15} />}
          <span className="hidden sm:inline">{isMicOn ? '마이크' : '음소거'}</span>
        </button>
        <div className="hidden sm:block h-4 w-px bg-control-strong/40" />
        <div className="hidden sm:block"><DeviceDropdown kind="audioinput" /></div>
      </div>

      {/* 카메라 */}
      <div className={`flex items-center rounded-full transition-colors shrink-0 ${isCamOn ? 'bg-control' : 'bg-control/50'}`}>
        <button
          onClick={() => localParticipant.setCameraEnabled(!isCamOn)}
          className={`flex items-center gap-1.5 py-2 pl-3 pr-3 sm:pl-3.5 sm:pr-1 text-[13px] font-medium ${isCamOn ? 'text-foreground-strong' : 'text-muted-foreground'}`}
          aria-label={isCamOn ? '카메라 끄기' : '카메라 켜기'}
        >
          {isCamOn ? <VideoIcon size={15} /> : <VideoOff size={15} />}
          <span className="hidden sm:inline">{isCamOn ? '카메라' : '카메라 끔'}</span>
        </button>
        <div className="hidden sm:block h-4 w-px bg-control-strong/40" />
        <div className="hidden sm:block"><DeviceDropdown kind="videoinput" /></div>
      </div>

      {/* 캐릭터 변경 */}
      <button
        onClick={() => setPickerOpen(true)}
        className="flex items-center gap-1.5 rounded-full bg-control/50 px-3 sm:px-3.5 py-2 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-control-strong hover:text-foreground-strong shrink-0"
        aria-label="캐릭터 변경"
        title="캐릭터 변경"
      >
        <Palette size={15} />
        <span className="hidden sm:inline">캐릭터</span>
      </button>

      {/* 구분선 — power user 버튼이 있을 때만 */}
      {isPowerUser && <div className="hidden sm:block mx-1 h-6 w-px bg-control" />}

      {/* 메가폰 (power user only) */}
      {isPowerUser && (
        <button
          onClick={onMegaphoneToggle}
          className={`flex items-center gap-1.5 rounded-full px-3 sm:px-3.5 py-2 text-[13px] font-medium transition-colors shrink-0 ${
            megaphone
              ? 'bg-amber-500 text-zinc-900'
              : 'bg-control/50 text-muted-foreground hover:bg-control-strong hover:text-foreground-strong'
          }`}
          aria-label={megaphone ? '메가폰 끄기' : '메가폰 켜기'}
          title={megaphone ? '메가폰 끄기' : '메가폰 켜기'}
        >
          <Megaphone size={15} />
          <span className="hidden sm:inline">메가폰</span>
        </button>
      )}

      {/* 조감 (power user only) */}
      {isPowerUser && (
        <button
          onClick={onBirdseyeToggle}
          className={`flex items-center gap-1.5 rounded-full px-3 sm:px-3.5 py-2 text-[13px] font-medium transition-colors shrink-0 ${
            birdseye
              ? 'bg-blue-600 text-white'
              : 'bg-control/50 text-muted-foreground hover:bg-control-strong hover:text-foreground-strong'
          }`}
          aria-label={birdseye ? '조감 모드 끄기' : '조감 모드 켜기'}
          title={birdseye ? '조감 모드 끄기' : '조감 모드 켜기'}
        >
          <LayoutGrid size={15} />
          <span className="hidden sm:inline">조감</span>
        </button>
      )}

      {/* 줌아웃 — 모든 권한 사용 가능 */}
      <button
        onClick={onZoomOutToggle}
        className={`flex items-center gap-1.5 rounded-full px-3 sm:px-3.5 py-2 text-[13px] font-medium transition-colors shrink-0 ${
          zoomedOut
            ? 'bg-blue-600 text-white'
            : 'bg-control/50 text-muted-foreground hover:bg-control-strong hover:text-foreground-strong'
        }`}
        aria-label={zoomedOut ? '줌아웃 끄기' : '맵 전체 보기'}
        title={zoomedOut ? '줌아웃 끄기' : '맵 전체 보기'}
      >
        <ZoomOut size={15} />
        <span className="hidden sm:inline">줌아웃</span>
      </button>

      {/* 영역 청취 (power user only) */}
      {isPowerUser && (
        <button
          onClick={onAreaListenToggle}
          className={`flex items-center gap-1.5 rounded-full px-3 sm:px-3.5 py-2 text-[13px] font-medium transition-colors shrink-0 ${
            areaListenMode
              ? 'bg-blue-600 text-white'
              : 'bg-control/50 text-muted-foreground hover:bg-control-strong hover:text-foreground-strong'
          }`}
          aria-label={areaListenMode ? '영역 청취 끄기' : '영역 청취 (드래그로 영역 선택)'}
          title={areaListenMode ? '영역 청취 끄기' : '영역 청취 (드래그로 영역 선택)'}
        >
          <Headphones size={15} />
          <span className="hidden sm:inline">영역 청취</span>
        </button>
      )}

      {/* 퇴장 구분선 */}
      <div className="hidden sm:block mx-1 h-6 w-px bg-control" />

      {/* 퇴장 */}
      <button
        onClick={onLeave}
        className="flex items-center gap-1.5 rounded-full bg-red-600 px-3 sm:px-4 py-2 text-[13px] font-medium text-white hover:bg-red-500 transition-colors shrink-0"
        aria-label="퇴장"
      >
        <PhoneOff size={15} />
        <span className="hidden sm:inline">퇴장</span>
      </button>

      {pickerOpen && (
        <LoungeCharacterPicker
          initialCharacter={profile.character}
          initialColorHue={profile.colorHue}
          onSave={async (p) => { await onProfileSave(p); }}
          onClose={() => setPickerOpen(false)}
          isSaving={isSavingProfile}
        />
      )}
    </div>
  );
}
