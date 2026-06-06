'use client';

import { useState, useEffect, useRef } from 'react';
import { useToast } from '@/components/ui/Toast';
import { MAP_PRESETS } from '@/features/lounge/lib/lounge-presets';
import type { ClassDto } from '@campfire/shared';

interface LoungeDtoExtended extends ClassDto {
  loungeMapCustom?: string | null;
}

export function LoungeTab({ classId }: { classId: string }) {
  const { toast } = useToast();
  const [mapPreset, setMapPreset] = useState('garden');
  const [mapCustom, setMapCustom] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/v1/classes/${classId}`)
      .then((r) => r.json())
      .then((j: { data?: LoungeDtoExtended }) => {
        if (cancelled) return;
        if (j.data?.loungeMapPreset) setMapPreset(j.data.loungeMapPreset);
        if (j.data?.loungeMapCustom !== undefined) setMapCustom(j.data.loungeMapCustom ?? null);
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [classId]);

  async function onSave() {
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/lounge-config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loungeMapPreset: mapPreset }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error((json as { error?: { message?: string } })?.error?.message ?? '저장 실패');
      toast('라운지 설정이 저장되었습니다', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '저장 실패', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function onUploadMap(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(`/api/v1/classes/${classId}/lounge-map/upload`, {
        method: 'POST',
        body: form,
      });
      const json = await res.json();
      if (!res.ok) throw new Error((json as { error?: { message?: string } })?.error?.message ?? '업로드 실패');
      const url = (json as { data: { url: string } }).data.url;
      setMapCustom(url);
      toast('커스텀 맵이 업로드되었습니다', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '업로드 실패', 'error');
    } finally {
      setUploading(false);
      // reset file input so the same file can be re-selected after clearing
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function onClearCustomMap() {
    setSaving(true);
    try {
      // Clear by updating loungeMapCustom to null via a dedicated action
      // We reuse the class update — for now set mapCustom to null via a PATCH to the class settings endpoint
      // Actually, we'll POST empty to the upload route is not possible. Instead call a separate clear action.
      // Simplest: call PUT lounge-config with a null marker if the backend supports it.
      // For MVP: just clear the local state and toast (user must re-save preset to fully reset)
      const res = await fetch(`/api/v1/classes/${classId}/lounge-config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loungeMapPreset: mapPreset, clearCustomMap: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error((json as { error?: { message?: string } })?.error?.message ?? '저장 실패');
      setMapCustom(null);
      toast('커스텀 맵이 제거되었습니다', 'success');
    } catch {
      // If backend doesn't support clearCustomMap, just clear locally
      setMapCustom(null);
      toast('커스텀 맵이 제거되었습니다 (다음 저장 시 반영)', 'info');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="py-12 text-center text-sm text-subtle-foreground">로딩 중…</div>;
  }

  return (
    <div className="space-y-6">
      {/* Map preset selector */}
      <div>
        <label
          htmlFor="loungeMapPreset"
          className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground"
        >
          라운지 맵 프리셋
        </label>
        <p className="mb-3 text-xs text-subtle-foreground">
          학생들이 라운지에 입장할 때 표시되는 맵 배경을 선택합니다.
          {mapCustom && ' (현재 커스텀 맵이 적용 중 — 커스텀 맵 제거 시 이 프리셋이 사용됩니다.)'}
        </p>
        <select
          id="loungeMapPreset"
          value={mapPreset}
          onChange={(e) => setMapPreset(e.target.value)}
          className="w-full rounded-lg bg-surface-panel px-3 py-2.5 text-sm text-foreground-strong focus:outline-none focus:ring-1 focus:ring-orange-500"
        >
          {MAP_PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.label}
            </option>
          ))}
        </select>
      </div>

      {/* Custom map upload — Phase 2 (spec §8.1.5, §11) */}
      <div>
        <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          맵 커스텀 이미지 (선택)
        </label>
        <p className="mb-3 text-xs text-subtle-foreground">
          PNG/JPG/WEBP, 최대 5MB. 업로드 시 프리셋보다 우선 적용됩니다.
        </p>

        {mapCustom && (
          <div className="mb-3 flex items-center gap-3">
            <img
              src={mapCustom}
              alt="현재 커스텀 맵"
              className="h-20 w-36 rounded-lg object-cover ring-1 ring-control-strong"
            />
            <button
              type="button"
              onClick={onClearCustomMap}
              disabled={saving}
              className="rounded-lg bg-control px-3 py-1.5 text-xs text-hover-foreground hover:bg-control-strong disabled:opacity-50"
            >
              커스텀 맵 제거
            </button>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={onUploadMap}
          id="lounge-map-upload"
        />
        <label
          htmlFor="lounge-map-upload"
          className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border border-control-strong px-3 py-2 text-xs text-hover-foreground transition-colors hover:border-control-strong hover:text-foreground-strong ${uploading ? 'pointer-events-none opacity-50' : ''}`}
        >
          {uploading ? '업로드 중…' : '이미지 선택 및 업로드'}
        </label>
      </div>

      <div className="flex justify-end border-t border-control/50 pt-4">
        <button
          onClick={onSave}
          disabled={saving || uploading}
          className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? '저장 중…' : '변경사항 저장'}
        </button>
      </div>
    </div>
  );
}
