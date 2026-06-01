'use client';

import { useEffect, useState } from 'react';

interface LectureStatus {
  open: boolean;
  aiSummaryEnabled: boolean;
}

/**
 * 클래스 강의 개폐 상태 폴링. 사이드바 강의 entry LIVE/닫힘 표시용.
 * 30초 주기 + jitter. Class.lectureOpen이 ground truth(LiveKit 폴링 제거).
 */
export function useLectureStatus(classId: string | null): LectureStatus {
  const [status, setStatus] = useState<LectureStatus>({ open: false, aiSummaryEnabled: true });

  useEffect(() => {
    if (!classId) {
      setStatus({ open: false, aiSummaryEnabled: true });
      return;
    }
    let cancelled = false;

    async function fetch_() {
      try {
        const res = await fetch(`/api/v1/classes/${classId}/lecture-status`);
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as { data: LectureStatus };
        if (!cancelled) setStatus(json.data);
      } catch {
        /* 폴링 — 무시 */
      }
    }

    void fetch_();
    const jitter = Math.floor(Math.random() * 10_000);
    const interval = setInterval(fetch_, 30_000 + jitter);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [classId]);

  return status;
}
