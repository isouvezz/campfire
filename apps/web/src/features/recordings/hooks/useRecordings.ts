'use client';

import { useCallback, useEffect, useState } from 'react';
import type { RecordingListItem } from '../_lib';

interface UseRecordingsResult {
  recordings: RecordingListItem[];
  isLoading: boolean;
  error: boolean;
  reload: () => void;
}

export function useRecordings(classId: string): UseRecordingsResult {
  const [recordings, setRecordings] = useState<RecordingListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true);
    setError(false);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/recordings`, { signal });
      if (!res.ok) { setError(true); return; }
      const json = await res.json() as { data: { recordings: RecordingListItem[] } };
      setRecordings(json.data.recordings);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      setError(true);
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  }, [classId]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  return { recordings, isLoading, error, reload: () => { void load(); } };
}
