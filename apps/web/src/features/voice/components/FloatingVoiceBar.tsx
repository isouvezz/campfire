'use client';

import { PhoneOff } from 'lucide-react';

interface FloatingVoiceBarProps {
  channelName: string;
  onLeave: () => void;
  /** 화상 채널 뷰로 복귀(채널 선택). */
  onReturn: () => void;
}

/**
 * 접속 중 다른 채널을 볼 때 화면 하단 모서리에 뜨는 영구 인디케이터.
 * "내가 어디에 라이브인지" 경계를 유지(디스코드형).
 */
export function FloatingVoiceBar({ channelName, onLeave, onReturn }: FloatingVoiceBarProps) {
  return (
    <div className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 z-40 flex items-center gap-2 rounded-full border border-[#202225] bg-[#232428] px-3 py-2 shadow-xl">
      <button
        type="button"
        onClick={onReturn}
        className="flex items-center gap-1.5 text-xs font-medium text-green-400 hover:text-green-300"
        title="화상 채널로 이동"
      >
        <span className="h-2 w-2 animate-pulse rounded-full bg-green-500" />
        🔊 {channelName}
      </button>
      <button
        type="button"
        onClick={onLeave}
        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-red-600 text-white hover:bg-red-500"
        aria-label="퇴장"
        title="퇴장"
      >
        <PhoneOff size={14} />
      </button>
    </div>
  );
}
