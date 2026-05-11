import { useCallback, useEffect, useState } from 'react';

interface PopupData {
  popup: { id: string; contentJson: unknown; enabled: boolean } | null;
  shouldShow: boolean;
}

export function useDailyPopup(classId: string | null) {
  const [data, setData] = useState<PopupData | null>(null);

  useEffect(() => {
    if (!classId) {
      setData(null);
      return;
    }
    let cancelled = false;
    fetch(`/api/v1/classes/${classId}/daily-popup`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!cancelled) setData(j?.data ?? null);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      });
    return () => {
      cancelled = true;
    };
  }, [classId]);

  const markSeen = useCallback(async () => {
    if (!classId) return;
    await fetch(`/api/v1/classes/${classId}/daily-popup/seen`, { method: 'POST' });
    setData((d) => (d ? { ...d, shouldShow: false } : d));
  }, [classId]);

  return { data, markSeen };
}
