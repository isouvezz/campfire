'use client';

import { Video } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLectureStatus } from '@/features/video/hooks/useLectureStatus';

interface LectureEntryProps {
  classId: string;
  /** 모더레이터(강사·보조강사·매니저): 강의가 닫혀 있어도 "강의 열기" 화면 진입을 위해 클릭 가능. */
  canOpen?: boolean;
}

export function LectureEntry({ classId, canOpen = false }: LectureEntryProps) {
  const router = useRouter();
  const { open } = useLectureStatus(classId);

  // 열려 있으면 누구나 입장, 닫혀 있으면 모더레이터만 진입(열기 화면)으로 이동 가능.
  const clickable = open || canOpen;

  return (
    <div className="flex p-2">
      <button
        type="button"
        onClick={() => { if (clickable) router.push(`/c/${classId}/video`); }}
        disabled={!clickable}
        className="flex w-full items-center gap-2 rounded-lg border border-[#ff60008c] bg-surface-raised px-3 py-2.5 text-sm font-semibold text-foreground-strong shadow-sm transition-colors enabled:hover:bg-hover disabled:cursor-default disabled:opacity-60 dark:border-0 dark:bg-gradient-to-r dark:from-[#2b2d31] dark:to-[#26282d] dark:shadow-none enabled:dark:hover:from-[#33363c] enabled:dark:hover:to-[#2c2e35]"
        aria-label={open ? '강의 입장' : canOpen ? '강의 열기' : '강의 준비 중'}
      >
        <Video size={16} className="shrink-0 text-campfire-500 dark:text-orange-400" aria-hidden />
        <span className="flex-1 text-left">강의</span>
        {open ? (
          <span className="flex items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" aria-hidden />
            LIVE
          </span>
        ) : canOpen ? (
          <span className="rounded bg-orange-600/80 px-1.5 py-0.5 text-[10px] font-semibold text-white">
            열기
          </span>
        ) : (
          <span className="rounded bg-control px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
            준비 중
          </span>
        )}
      </button>
    </div>
  );
}
