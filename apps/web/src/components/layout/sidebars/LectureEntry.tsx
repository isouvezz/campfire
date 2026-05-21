'use client';

import { Video } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLectureStatus } from '@/features/video/hooks/useLectureStatus';

interface LectureEntryProps {
  classId: string;
}

/**
 * 채팅 사이드바 최상단 강의 entry.
 *
 * - 일반 채널/카테고리와 시각적으로 구분 (배경 + 굵은 보더).
 * - LIVE 상태(LiveKit room 참가자 1명 이상)일 때 인터넷 방송 스타일의 빨간 LIVE 뱃지.
 * - 클릭 시 강의 화면(/c/{classId}/video)으로 이동.
 */
export function LectureEntry({ classId }: LectureEntryProps) {
  const router = useRouter();
  const { isLive, participantCount } = useLectureStatus(classId);

  return (
    <div className="flex p-2">
      <button
        type="button"
        onClick={() => router.push(`/c/${classId}/video`)}
        className="flex w-full items-center gap-2 bg-gradient-to-r from-[#2b2d31] to-[#26282d] px-3 py-2.5 text-sm font-semibold text-white transition-colors hover:from-[#33363c] hover:to-[#2c2e35] rounded-lg"
        aria-label="강의 입장"
      >
        <Video size={16} className="shrink-0 text-orange-400" aria-hidden />
        <span className="flex-1 text-left">강의</span>
        {isLive && (
          <span className="flex items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" aria-hidden />
            LIVE
          </span>
        )}
        {isLive && participantCount > 0 && (
          <span className="text-[11px] tabular-nums text-zinc-400">{participantCount}</span>
        )}
      </button>
    </div>
  );
}
