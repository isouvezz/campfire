import { useEffect, useRef } from 'react';

/**
 * Phase 4a Task 12: 라운지 좌표 best-effort REST upsert 훅.
 *
 * - SPAWN: classId 변경 후 1s 시점에 1회 POST (입장 직후 첫 좌표 확보)
 * - SAMPLE: 30s 주기 POST
 *
 * 실패는 swallow — best-effort 동기화. UX에 영향 주지 않음.
 *
 * @param classId  라운지 컨텍스트의 classId. null이면 sync 비활성.
 * @param getCurrentPos  최신 좌표를 반환하는 stable getter. ref-backed 권장.
 */
export function useLoungePositionSync(
  classId: string | null,
  getCurrentPos: () => { x: number; y: number } | null,
) {
  const spawnSentRef = useRef(false);

  useEffect(() => {
    if (!classId) return;
    spawnSentRef.current = false;

    const post = async (kind: 'SPAWN' | 'SAMPLE') => {
      const pos = getCurrentPos();
      if (!pos) return;
      try {
        await fetch(`/api/v1/classes/${classId}/lounge-position`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ x: pos.x, y: pos.y, kind }),
        });
      } catch {
        /* swallow — best-effort sync */
      }
    };

    // SPAWN: 1s 후 첫 좌표가 확보되었으면 1회 POST
    const spawnTimer = setTimeout(async () => {
      if (spawnSentRef.current) return;
      await post('SPAWN');
      spawnSentRef.current = true;
    }, 1000);

    // SAMPLE: 30s 주기
    const sampleTimer = setInterval(() => {
      void post('SAMPLE');
    }, 30_000);

    return () => {
      clearTimeout(spawnTimer);
      clearInterval(sampleTimer);
    };
  }, [classId, getCurrentPos]);
}
