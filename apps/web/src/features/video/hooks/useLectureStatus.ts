'use client';

import { useEffect, useRef, useState } from 'react';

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
  // 마지막 push 적용 시각 — 진행 중이던 stale 폴링이 더 최신인 push를 덮어쓰지 않게 가드.
  const lastPushAtRef = useRef(0);

  useEffect(() => {
    if (!classId) {
      setStatus({ open: false, aiSummaryEnabled: true });
      return;
    }
    let cancelled = false;

    async function fetch_() {
      const startedAt = Date.now();
      try {
        const res = await fetch(`/api/v1/classes/${classId}/lecture-status`);
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as { data: LectureStatus };
        // 이 폴이 시작된 시점 이후(동시 포함) push가 도착했다면 push가 더 최신이므로 stale 폴로 덮지 않는다.
        if (!cancelled && lastPushAtRef.current < startedAt) setStatus(json.data);
      } catch {
        /* 폴링 — 무시 */
      }
    }

    void fetch_();
    const jitter = Math.floor(Math.random() * 10_000);
    const interval = setInterval(fetch_, 30_000 + jitter);

    // 실시간 푸시(AppShell이 소켓 lecture:status를 브리지) → 즉시 반영. 폴링은 fallback.
    function onPush(e: Event) {
      const detail = (e as CustomEvent).detail as { classId?: string; open?: boolean; aiSummaryEnabled?: boolean } | undefined;
      if (!detail || detail.classId !== classId || typeof detail.open !== 'boolean') return;
      if (cancelled) return;
      lastPushAtRef.current = Date.now();
      setStatus({ open: detail.open, aiSummaryEnabled: detail.aiSummaryEnabled ?? true });
    }
    window.addEventListener('campfire:lecture-status', onPush);

    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener('campfire:lecture-status', onPush);
    };
  }, [classId]);

  return status;
}
