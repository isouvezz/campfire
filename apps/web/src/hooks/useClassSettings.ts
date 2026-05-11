import { useCallback, useEffect, useState } from 'react';
import type { ClassDto } from '@campfire/shared';
import { dispatchClassBrandingRefresh } from './useClassBranding';

export function useClassSettings(classId: string) {
  const [data, setData] = useState<ClassDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/v1/classes/${classId}`)
      .then((r) => r.json())
      .then((j) => { if (!cancelled) setData(j.data); })
      .catch((e) => { if (!cancelled) setError(String(e)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [classId]);

  const update = useCallback(async (patch: Partial<ClassDto>) => {
    const res = await fetch(`/api/v1/classes/${classId}/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error?.message ?? '저장 실패');
    setData(json.data.class);
    dispatchClassBrandingRefresh();
    return json.data.class as ClassDto;
  }, [classId]);

  const uploadBranding = useCallback(async (file: File): Promise<string> => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`/api/v1/classes/${classId}/branding/upload`, { method: 'POST', body: fd });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error?.message ?? '업로드 실패');
    return json.data.url;
  }, [classId]);

  return { data, loading, error, update, uploadBranding };
}
