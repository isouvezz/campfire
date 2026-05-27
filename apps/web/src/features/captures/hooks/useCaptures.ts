'use client';
import { useEffect, useState } from 'react';
import type { JobGroup, RosterMember } from '../lib/group-captures';

export interface CapturesData { jobs: JobGroup[]; roster: RosterMember[]; }

/** baseUrl 예: `/api/v1/classes/c-1/captures` (web) 또는 `/api/v1/admin/captures?classId=c-1` (admin). */
export function useCaptures(baseUrl: string, date: string) {
  const [data, setData] = useState<CapturesData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(false);
    const sep = baseUrl.includes('?') ? '&' : '?';
    fetch(`${baseUrl}${sep}date=${date}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j: { data: CapturesData }) => { if (!cancelled) setData(j.data); })
      .catch(() => { if (!cancelled) setError(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [baseUrl, date]);
  return { data, loading, error };
}
