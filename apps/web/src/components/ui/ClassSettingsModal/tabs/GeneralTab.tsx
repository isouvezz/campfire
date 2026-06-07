'use client';

import { useState, useEffect } from 'react';
import { ImagePlus } from 'lucide-react';
import type { CaptureScheduleRule, CaptureExclusion } from '@campfire/shared';
import { normalizeHomepageUrl, normalizeExclusion } from '@campfire/shared';
import { useClassSettings } from '@/hooks/useClassSettings';
import { useToast } from '@/components/ui/Toast';
import { CameraCaptureScheduleSection } from './CameraCaptureScheduleSection';

export function GeneralTab({ classId }: { classId: string }) {
  const { data, loading, update, uploadBranding } = useClassSettings(classId);
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [brandingImage, setBrandingImage] = useState<string | null>(null);
  const [homepageUrl, setHomepageUrl] = useState('');
  const [cameraCaptureEnabled, setCameraCaptureEnabled] = useState(true);
  const [cameraCaptureSchedule, setCameraCaptureSchedule] = useState<CaptureScheduleRule[]>([]);
  const [cameraCaptureExcludeHolidays, setCameraCaptureExcludeHolidays] = useState(false);
  const [cameraCaptureManualHolidays, setCameraCaptureManualHolidays] = useState<CaptureExclusion[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!data) return;
    setName(data.name);
    setDescription(data.description ?? '');
    setBrandingImage(data.brandingImage);
    setHomepageUrl(data.homepageUrl ?? '');
    setCameraCaptureEnabled(data.cameraCaptureEnabled);
    setCameraCaptureSchedule(data.cameraCaptureSchedule ?? []);
    setCameraCaptureExcludeHolidays(data.cameraCaptureExcludeHolidays ?? false);
    // 레거시 문자열·객체 혼재 가능 → 정규화해서 로드
    setCameraCaptureManualHolidays(
      ((data.cameraCaptureManualHolidays ?? []) as unknown[]).flatMap((e) => {
        const n = normalizeExclusion(e);
        return n ? [n] : [];
      }),
    );
  }, [data]);

  async function onSave() {
    if (!name.trim()) {
      toast('클래스 이름을 입력하세요', 'error');
      return;
    }
    const normalizedUrl = normalizeHomepageUrl(homepageUrl);
    if (!normalizedUrl.ok) {
      toast('홈페이지 URL은 http(s):// 형식이어야 합니다', 'error');
      return;
    }
    setSaving(true);
    try {
      await update({
        name: name.trim(),
        description: description.trim() || null,
        // 이미지 전용: 로고 이미지가 있으면 image 모드, 없으면 플랫폼 기본(inherit)으로 폴백.
        brandingMode: brandingImage ? 'image' : 'inherit',
        brandingText: null,
        brandingImage: brandingImage,
        homepageUrl: normalizedUrl.value,
        cameraCaptureEnabled,
        cameraCaptureSchedule,
        cameraCaptureExcludeHolidays,
        // 저장 전 정규화(불완전 시간 → 종일, 불량 항목 제거)로 검증 통과 보장
        cameraCaptureManualHolidays: cameraCaptureManualHolidays.flatMap((e) => {
          const n = normalizeExclusion(e);
          return n ? [n] : [];
        }),
      });
      toast('저장되었습니다', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '저장 실패', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function onUpload(file: File) {
    setUploading(true);
    try {
      const url = await uploadBranding(file);
      setBrandingImage(url);
      toast('이미지 업로드 완료. 저장 버튼을 눌러 적용하세요.', 'info');
    } catch (e) {
      toast(e instanceof Error ? e.message : '이미지 업로드 실패', 'error');
    } finally {
      setUploading(false);
    }
  }

  if (loading || !data) {
    return <div className="py-12 text-center text-sm text-subtle-foreground">로딩 중…</div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <label htmlFor="classNameInput" className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          클래스 이름
        </label>
        <input
          id="classNameInput"
          type="text"
          maxLength={50}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded-lg bg-surface-panel px-3 py-2.5 text-sm text-foreground-strong placeholder-faint-foreground focus:outline-none focus:ring-1 focus:ring-orange-500"
        />
      </div>

      <div>
        <label htmlFor="classDescInput" className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          설명 (선택)
        </label>
        <textarea
          id="classDescInput"
          rows={3}
          maxLength={500}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="클래스에 대한 간단한 설명"
          className="w-full resize-none rounded-lg bg-surface-panel px-3 py-2.5 text-sm text-foreground-strong placeholder-faint-foreground focus:outline-none focus:ring-1 focus:ring-orange-500"
        />
        <p className="mt-1 text-[10px] text-faint-foreground">{description.length}/500</p>
      </div>

      <div>
        <label htmlFor="classHomeUrlInput" className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          홈페이지 URL (선택)
        </label>
        <input
          id="classHomeUrlInput"
          type="url"
          inputMode="url"
          maxLength={500}
          value={homepageUrl}
          onChange={(e) => setHomepageUrl(e.target.value)}
          placeholder="https://..."
          className="w-full rounded-lg bg-surface-panel px-3 py-2.5 text-sm text-foreground-strong placeholder-faint-foreground focus:outline-none focus:ring-1 focus:ring-orange-500"
        />
        <p className="mt-1 text-[10px] text-faint-foreground">사이드바 집 아이콘 버튼이 이 주소를 새 창으로 엽니다.</p>
      </div>

      <div>
        <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">로고</label>
        <div className="flex items-center gap-3 rounded-lg bg-surface-panel p-3">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-modal ring-1 ring-control">
            {brandingImage ? (
              <img src={brandingImage} alt="현재 로고" className="h-full w-full object-contain" />
            ) : (
              <ImagePlus size={20} className="text-faint-foreground" />
            )}
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-control px-3 py-1.5 text-xs font-medium text-foreground-strong transition-colors hover:bg-control-strong">
                <span>{uploading ? '업로드 중…' : brandingImage ? '이미지 교체' : '이미지 업로드'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  disabled={uploading}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void onUpload(f);
                    e.target.value = '';
                  }}
                />
              </label>
              {brandingImage && (
                <button
                  type="button"
                  onClick={() => setBrandingImage(null)}
                  disabled={uploading}
                  className="rounded-lg px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-red-600 dark:hover:text-red-300 disabled:opacity-50"
                >
                  제거
                </button>
              )}
            </div>
            <p className="text-[10px] text-subtle-foreground">JPG, PNG, WEBP · 최대 2MB</p>
          </div>
        </div>
      </div>

      <CameraCaptureScheduleSection
        enabled={cameraCaptureEnabled}
        onEnabledChange={setCameraCaptureEnabled}
        schedule={cameraCaptureSchedule}
        onScheduleChange={setCameraCaptureSchedule}
        excludeHolidays={cameraCaptureExcludeHolidays}
        onExcludeHolidaysChange={setCameraCaptureExcludeHolidays}
        exclusions={cameraCaptureManualHolidays}
        onExclusionsChange={setCameraCaptureManualHolidays}
      />

      <div className="flex justify-end border-t border-control/50 pt-4">
        <button
          onClick={onSave}
          disabled={saving || uploading || !name.trim()}
          className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? '저장 중…' : '변경사항 저장'}
        </button>
      </div>
    </div>
  );
}
