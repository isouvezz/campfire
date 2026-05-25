'use client';

import { useState, useEffect } from 'react';
import { ImagePlus } from 'lucide-react';
import { useClassSettings } from '@/hooks/useClassSettings';
import { useToast } from '@/components/ui/Toast';

export function GeneralTab({ classId }: { classId: string }) {
  const { data, loading, update, uploadBranding } = useClassSettings(classId);
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [brandingMode, setBrandingMode] = useState<'inherit' | 'text' | 'image'>('inherit');
  const [brandingText, setBrandingText] = useState('');
  const [brandingImage, setBrandingImage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!data) return;
    setName(data.name);
    setDescription(data.description ?? '');
    setBrandingMode(data.brandingMode as 'inherit' | 'text' | 'image');
    setBrandingText(data.brandingText ?? '');
    setBrandingImage(data.brandingImage);
  }, [data]);

  async function onSave() {
    if (!name.trim()) {
      toast('클래스 이름을 입력하세요', 'error');
      return;
    }
    setSaving(true);
    try {
      await update({
        name: name.trim(),
        description: description.trim() || null,
        brandingMode,
        brandingText: brandingMode === 'text' ? brandingText.trim() || null : null,
        brandingImage: brandingMode === 'image' ? brandingImage : null,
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
    return <div className="py-12 text-center text-sm text-zinc-500">로딩 중…</div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <label htmlFor="classNameInput" className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
          클래스 이름
        </label>
        <input
          id="classNameInput"
          type="text"
          maxLength={50}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded-lg bg-[#2c2e35] px-3 py-2.5 text-sm text-white placeholder-zinc-600 focus:outline-none focus:ring-1 focus:ring-orange-500"
        />
      </div>

      <div>
        <label htmlFor="classDescInput" className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
          설명 (선택)
        </label>
        <textarea
          id="classDescInput"
          rows={3}
          maxLength={500}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="클래스에 대한 간단한 설명"
          className="w-full resize-none rounded-lg bg-[#2c2e35] px-3 py-2.5 text-sm text-white placeholder-zinc-600 focus:outline-none focus:ring-1 focus:ring-orange-500"
        />
        <p className="mt-1 text-[10px] text-zinc-600">{description.length}/500</p>
      </div>

      <div>
        <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-400">로고</label>
        <div className="flex flex-wrap gap-2">
          {(
            [
              { value: 'inherit', label: '기본 (플랫폼)' },
              { value: 'text', label: '텍스트' },
              { value: 'image', label: '이미지' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setBrandingMode(opt.value)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                brandingMode === opt.value
                  ? 'border-orange-500/40 bg-orange-500/10 text-orange-200'
                  : 'border-zinc-700 bg-[#2c2e35] text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {brandingMode === 'text' && (
          <input
            type="text"
            maxLength={40}
            value={brandingText}
            onChange={(e) => setBrandingText(e.target.value)}
            placeholder="🚀 마이클래스"
            className="mt-3 w-full rounded-lg bg-[#2c2e35] px-3 py-2.5 text-sm text-white placeholder-zinc-600 focus:outline-none focus:ring-1 focus:ring-orange-500"
          />
        )}

        {brandingMode === 'image' && (
          <div className="mt-3 flex items-center gap-3 rounded-lg bg-[#2c2e35] p-3">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-900 ring-1 ring-zinc-700">
              {brandingImage ? (
                <img src={brandingImage} alt="현재 로고" className="h-full w-full object-contain" />
              ) : (
                <ImagePlus size={20} className="text-zinc-600" />
              )}
            </div>
            <div className="flex flex-col gap-1">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-zinc-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-zinc-600">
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
              <p className="text-[10px] text-zinc-500">JPG, PNG, WEBP · 최대 2MB</p>
            </div>
          </div>
        )}
      </div>

      <div className="flex justify-end border-t border-zinc-700/50 pt-4">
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
