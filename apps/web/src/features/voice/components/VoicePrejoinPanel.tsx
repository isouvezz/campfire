'use client';

import { LecturePrejoin } from '@/features/video/components/LecturePrejoin';

interface VoicePrejoinPanelProps {
  channelId: string;
  channelName: string;
  isConnecting: boolean;
  error: string | null;
  onJoin: () => void;
}

/**
 * 화상 채널 입장 전 프리조인. 강의 프리조인(LecturePrejoin)을 카피만 바꿔 재사용.
 * mode는 기본 'join'(AI 체크박스 없음). 입장 시 useVoiceChannel.join 호출.
 */
export function VoicePrejoinPanel({ channelName, isConnecting, error, onJoin }: VoicePrejoinPanelProps) {
  return (
    <div className="h-full bg-[#1e1f22]">
      <LecturePrejoin
        isConnecting={isConnecting}
        error={error}
        mode="join"
        prompt={`🔊 ${channelName} 화상 채널에 입장합니다.`}
        joinLabel="입장"
        onJoin={() => onJoin()}
      />
    </div>
  );
}
