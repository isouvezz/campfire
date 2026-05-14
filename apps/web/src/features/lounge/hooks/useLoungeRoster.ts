'use client';
import { useEffect, useState } from 'react';

/**
 * 라운지 현재 인원수 polling (10초 간격). LoungePanel CTA용.
 */
export function useLoungeRoster(classId: string | null): { count: number; isLoading: boolean } {
  const [count, setCount] = useState(0);
  const [isLoading, setIsLoading] = useState<boolean>(!!classId);

  useEffect(() => {
    if (!classId) { setIsLoading(false); return; }

    let cancelled = false;
    async function fetchOnce() {
      try {
        const res = await fetch(`/api/v1/classes/${classId}/lounge-roster`);
        if (cancelled) return;
        if (!res.ok) return;
        const json = await res.json() as { data: { count: number } };
        setCount(json.data.count);
      } catch { /* network — non-critical */ }
      finally { if (!cancelled) setIsLoading(false); }
    }
    fetchOnce();
    const interval = setInterval(fetchOnce, 10000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [classId]);

  return { count, isLoading };
}
