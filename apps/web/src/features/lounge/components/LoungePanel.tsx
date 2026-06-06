'use client';
import { useState } from 'react';
import { Coffee } from 'lucide-react';
import { useLoungeRoster } from '../hooks/useLoungeRoster';
import { useLoungeProfile } from '../hooks/useLoungeProfile';
import { LoungeCharacterPicker } from './LoungeCharacterPicker';

interface Props {
  classId: string;
  onEnter: () => void;
  isVideoTabConnected: boolean;
  isConnecting: boolean;
  error: string | null;
  initialCharacter?: string;
  initialColorHue?: number;
}

export function LoungePanel({ classId, onEnter, isVideoTabConnected, isConnecting, error, initialCharacter = 'doux', initialColorHue = 0 }: Props) {
  const { count } = useLoungeRoster(classId);
  const { profile, setProfile, isSaving } = useLoungeProfile({ character: initialCharacter, colorHue: initialColorHue });
  const [pickerOpen, setPickerOpen] = useState(false);
  const disabled = isVideoTabConnected || isConnecting;

  return (
    <div className="flex h-full flex-col items-center justify-center gap-4">
      <Coffee size={48} className="text-faint-foreground" />
      <p className="text-muted-foreground">라운지에 입장하여 자유롭게 대화하시겠습니까?</p>
      <p className="text-xs text-faint-foreground">근접 사용자끼리 음성·비디오로 자유롭게 대화할 수 있습니다 · 현재 {count}명 활동 중</p>
      {isVideoTabConnected && <p className="text-sm text-yellow-400">강의 탭에서 먼저 나가주세요</p>}
      {error && <p className="text-sm text-red-400">{error}</p>}
      <div className="flex items-center gap-2">
        <button
          onClick={() => setPickerOpen(true)}
          className="rounded-lg border border-control-strong px-6 py-2.5 text-sm font-medium text-hover-foreground hover:border-zinc-500 hover:bg-zinc-700/50"
        >
          캐릭터 변경
        </button>
        <button
          onClick={onEnter}
          disabled={disabled}
          className="rounded-lg bg-orange-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isConnecting ? '연결 중...' : '라운지 입장'}
        </button>
      </div>
      {pickerOpen && (
        <LoungeCharacterPicker
          initialCharacter={profile.character}
          initialColorHue={profile.colorHue}
          onSave={setProfile}
          onClose={() => setPickerOpen(false)}
          isSaving={isSaving}
        />
      )}
    </div>
  );
}
