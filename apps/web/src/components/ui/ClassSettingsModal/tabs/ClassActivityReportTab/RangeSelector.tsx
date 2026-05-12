'use client';

import { useState, useEffect } from 'react';
import { presetToRange, type Preset } from './_lib';

interface RangeSelectorProps {
  /** 현재 선택된 preset */
  preset: Preset;
  /** 사용자 정의 시작일 (YYYY-MM-DD, KST) */
  customStart: string;
  /** 사용자 정의 종료일 (YYYY-MM-DD, KST, exclusive) */
  customEnd: string;
  /** 변경 시 부모로 통지 — preset 그대로 또는 custom 입력 */
  onChange: (next: { preset: Preset; customStart: string; customEnd: string }) => void;
}

const PRESETS: Array<{ value: Preset; label: string }> = [
  { value: '7d', label: '지난 7일' },
  { value: '30d', label: '지난 30일' },
  { value: '90d', label: '지난 90일' },
  { value: 'custom', label: '사용자 정의' },
];

export function RangeSelector({ preset, customStart, customEnd, onChange }: RangeSelectorProps) {
  const [todayKst, setTodayKst] = useState<string>('');
  useEffect(() => {
    const now = new Date();
    const kstNow = new Date(now.getTime() + 9 * 60 * 60 * 1000);
    const y = kstNow.getUTCFullYear();
    const m = String(kstNow.getUTCMonth() + 1).padStart(2, '0');
    const d = String(kstNow.getUTCDate()).padStart(2, '0');
    setTodayKst(`${y}-${m}-${d}`);
  }, []);

  function handlePresetClick(p: Preset) {
    if (p === 'custom') {
      if (preset !== 'custom') {
        const r = presetToRange('7d');
        onChange({ preset: 'custom', customStart: r.start, customEnd: r.end });
      } else {
        onChange({ preset: 'custom', customStart, customEnd });
      }
    } else {
      onChange({ preset: p, customStart, customEnd });
    }
  }

  function handleStartChange(v: string) {
    if (v && customEnd && v >= customEnd) return;
    onChange({ preset: 'custom', customStart: v, customEnd });
  }

  function handleEndChange(v: string) {
    if (v && customStart && customStart >= v) return;
    onChange({ preset: 'custom', customStart, customEnd: v });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <button
            key={p.value}
            type="button"
            onClick={() => handlePresetClick(p.value)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              preset === p.value
                ? 'bg-orange-600 text-white'
                : 'bg-zinc-700 text-zinc-300 hover:bg-zinc-600'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {preset === 'custom' && (
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <input
            type="date"
            value={customStart}
            max={todayKst}
            onChange={(e) => handleStartChange(e.target.value)}
            className="rounded border border-zinc-600 bg-zinc-800 px-2 py-1 text-white"
          />
          <span>~</span>
          <input
            type="date"
            value={customEnd}
            max={todayKst}
            onChange={(e) => handleEndChange(e.target.value)}
            className="rounded border border-zinc-600 bg-zinc-800 px-2 py-1 text-white"
          />
        </div>
      )}
    </div>
  );
}
