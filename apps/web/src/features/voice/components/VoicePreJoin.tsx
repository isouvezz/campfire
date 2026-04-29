'use client';

import { PreJoin, type LocalUserChoices } from '@livekit/components-react';
import { useState } from 'react';
import { getMediaSettings, saveMediaSettings } from '@/lib/media-settings';
import { useToast } from '@/components/ui/Toast';

interface VoicePreJoinProps {
  channelName: string;
  onJoin: (opts: { audioEnabled: boolean; videoEnabled: boolean }) => void;
  onCancel: () => void;
}

export function VoicePreJoin({ channelName, onJoin, onCancel }: VoicePreJoinProps) {
  const { toast } = useToast();
  const [defaults] = useState<Partial<LocalUserChoices>>(() => {
    const settings = getMediaSettings();
    return {
      username: '',
      videoEnabled: false,
      audioEnabled: false,
      videoDeviceId: settings.videoInputId ?? '',
      audioDeviceId: settings.audioInputId ?? '',
    };
  });

  function handleSubmit(values: LocalUserChoices) {
    saveMediaSettings({
      audioInputId: values.audioDeviceId,
      videoInputId: values.videoDeviceId,
    });
    onJoin({ audioEnabled: values.audioEnabled, videoEnabled: values.videoEnabled });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="w-full max-w-lg rounded-xl border border-zinc-800 bg-[#2c2e35] p-6">
        <h2 className="mb-4 text-lg font-semibold text-white">
          🔊 {channelName} 참여
        </h2>
        <p className="mb-4 text-xs text-zinc-400">
          마이크와 카메라 상태를 확인한 뒤 참여하세요. 마이크는 기본 꺼짐 상태입니다.
        </p>
        <PreJoin
          defaults={defaults}
          onSubmit={handleSubmit}
          onError={(err) => {
            console.error('PreJoin error:', err);
            toast(`마이크/카메라 접근 오류: ${err.message}`, 'error');
          }}
          joinLabel="참여"
          persistUserChoices={false}
        />
        <button
          type="button"
          onClick={onCancel}
          className="mt-3 w-full rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-400 hover:bg-zinc-800"
        >
          취소
        </button>
      </div>
    </div>
  );
}
