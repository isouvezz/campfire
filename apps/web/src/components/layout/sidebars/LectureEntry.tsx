'use client';

import { Video } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLectureStatus } from '@/features/video/hooks/useLectureStatus';

interface LectureEntryProps {
  classId: string;
}

export function LectureEntry({ classId }: LectureEntryProps) {
  const router = useRouter();
  const { open } = useLectureStatus(classId);

  return (
    <div className="flex p-2">
      <button
        type="button"
        onClick={() => { if (open) router.push(`/c/${classId}/video`); }}
        disabled={!open}
        className="flex w-full items-center gap-2 bg-gradient-to-r from-[#2b2d31] to-[#26282d] px-3 py-2.5 text-sm font-semibold text-white transition-colors enabled:hover:from-[#33363c] enabled:hover:to-[#2c2e35] rounded-lg disabled:cursor-default disabled:opacity-60"
        aria-label={open ? '강의 입장' : '강의 준비 중'}
      >
        <Video size={16} className="shrink-0 text-orange-400" aria-hidden />
        <span className="flex-1 text-left">강의</span>
        {open ? (
          <span className="flex items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" aria-hidden />
            LIVE
          </span>
        ) : (
          <span className="rounded bg-zinc-700 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
            준비 중
          </span>
        )}
      </button>
    </div>
  );
}
