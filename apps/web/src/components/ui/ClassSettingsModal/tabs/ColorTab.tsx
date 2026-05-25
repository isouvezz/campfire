'use client';

import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { COLOR_PRESETS, type ColorPreset } from '@campfire/shared';
import { useClassSettings } from '@/hooks/useClassSettings';
import { useToast } from '@/components/ui/Toast';
import { ColorDot } from '@/components/ui/ColorDot';

export function ColorTab({ classId }: { classId: string }) {
  const { data, loading, update } = useClassSettings(classId);
  const { toast } = useToast();
  const [selected, setSelected] = useState<ColorPreset | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) setSelected(data.colorPreset as ColorPreset | null);
  }, [data]);

  async function onPick(c: ColorPreset | null) {
    if (saving) return;
    const prev = selected;
    setSelected(c);
    setSaving(true);
    try {
      await update({ colorPreset: c });
      toast('색상이 적용되었습니다', 'success');
    } catch (e) {
      setSelected(prev);
      toast(e instanceof Error ? e.message : '저장 실패', 'error');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="py-12 text-center text-sm text-zinc-500">로딩 중…</div>;

  return (
    <div className="space-y-5">
      <p className="text-sm text-zinc-400">
        클래스 색상은 사이드바 클래스 목록에서 좌측 점으로 표시됩니다.
      </p>

      <div>
        <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
          색상 선택
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => onPick(null)}
            disabled={saving}
            aria-label="색상 없음"
            aria-pressed={selected === null}
            className={`flex h-11 w-11 items-center justify-center rounded-lg border text-[10px] font-medium transition-all disabled:opacity-50 ${
              selected === null
                ? 'border-orange-500/40 bg-orange-500/10 text-orange-200'
                : 'border-zinc-700 bg-[#2c2e35] text-zinc-500 hover:border-zinc-600'
            }`}
          >
            없음
          </button>
          {COLOR_PRESETS.map((c) => (
            <button
              key={c}
              onClick={() => onPick(c)}
              disabled={saving}
              aria-label={`색상 ${c}`}
              aria-pressed={selected === c}
              className={`relative flex h-11 w-11 items-center justify-center rounded-lg transition-all disabled:opacity-50 ${
                selected === c ? 'ring-2 ring-white/80 ring-offset-2 ring-offset-[#313338]' : 'hover:ring-2 hover:ring-zinc-600 hover:ring-offset-2 hover:ring-offset-[#313338]'
              }`}
            >
              <ColorDot color={c} size={24} />
              {selected === c && (
                <Check size={14} className="absolute text-white drop-shadow" strokeWidth={3} />
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
