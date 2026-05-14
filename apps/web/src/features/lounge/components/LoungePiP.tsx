'use client';
import { useRemoteParticipants } from '@livekit/components-react';
import { Coffee, X } from 'lucide-react';

interface Props {
  onExpand: () => void;
  onLeave: () => void;
}

export function LoungePiP({ onExpand, onLeave }: Props) {
  const remoteParticipants = useRemoteParticipants();
  // +1 for self
  const count = remoteParticipants.length + 1;

  return (
    <button
      onClick={onExpand}
      className="fixed top-3 right-4 z-40 flex items-center gap-2 rounded-full bg-orange-600 px-3 py-1.5 text-xs font-medium text-white shadow-lg hover:bg-orange-500 transition-colors"
      aria-label="라운지로 이동"
    >
      <Coffee size={14} />
      <span>라운지 활동 중 ({count}명)</span>
      <span
        role="button"
        tabIndex={0}
        onClick={(e) => { e.stopPropagation(); onLeave(); }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); onLeave(); } }}
        className="ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-orange-700/60 hover:bg-orange-800"
        aria-label="라운지 나가기"
      >
        <X size={10} />
      </span>
    </button>
  );
}
