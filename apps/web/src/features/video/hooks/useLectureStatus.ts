'use client';

import { useEffect, useState } from 'react';

interface LectureStatus {
  isLive: boolean;
  participantCount: number;
}

/**
 * 클래스 강의 LiveKit room 활성 상태 폴링. 사이드바 LIVE 뱃지·인원수 표시용.
 * 15초 주기 + jitter — LiveKit RoomService listParticipants가 ground truth.
 */
export function useLectureStatus(classId: string | null): LectureStatus {
  const [status, setStatus] = useState<LectureStatus>({ isLive: false, participantCount: 0 });

  useEffect(() => {
    if (!classId) {
      setStatus({ isLive: false, participantCount: 0 });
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
    // 30s polling + 0~10s jitter — 다수 클래스 동시 사이드바 노출 시 API spike 완화.
    const jitter = Math.floor(Math.random() * 10_000);
    const interval = setInterval(fetch_, 30_000 + jitter);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [classId]);

  return status;
}
