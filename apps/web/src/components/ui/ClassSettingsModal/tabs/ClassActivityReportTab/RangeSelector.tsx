'use client';

import { useState, useEffect } from 'react';
import { DASHBOARD_RANGE_MAX_DAYS } from '@campfire/shared';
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

// Phase 4b: dashboard endpoint가 heatmap 자릿수·timeline rect 폭 보호를 위해 30일까지만 허용.
// preset은 30일 이하만 노출하고, custom range는 31일 이상 선택 시 경고 + 차단.
const PRESETS: Array<{ value: Preset; label: string }> = [
  { value: '7d', label: '지난 7일' },
  { value: '30d', label: '지난 30일' },
  { value: 'custom', label: '사용자 정의' },
];

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** start/end (YYYY-MM-DD, KST) → 일수 차이. 잘못된 입력이면 null. */
export function diffDays(start: string, end: string): number | null {
  if (!start || !end) return null;
  const s = new Date(`${start}T00:00:00Z`).getTime();
  const e = new Date(`${end}T00:00:00Z`).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e)) return null;
  if (e <= s) return null;
  return Math.round((e - s) / ONE_DAY_MS);
}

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

  const customDays =
    preset === 'custom' ? diffDays(customStart, customEnd) : null;
  const rangeTooLarge =
    preset === 'custom' && customDays !== null && customDays > DASHBOARD_RANGE_MAX_DAYS;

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
                : 'bg-control text-hover-foreground hover:bg-control-strong'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {preset === 'custom' && (
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="date"
              value={customStart}
              max={todayKst}
              onChange={(e) => handleStartChange(e.target.value)}
              className={`rounded border px-2 py-1 text-foreground-strong ${
                rangeTooLarge
                  ? 'border-red-500 bg-hover'
                  : 'border-control-strong bg-hover'
              }`}
              aria-invalid={rangeTooLarge}
            />
            <span>~</span>
            <input
              type="date"
              value={customEnd}
              max={todayKst}
              onChange={(e) => handleEndChange(e.target.value)}
              className={`rounded border px-2 py-1 text-foreground-strong ${
                rangeTooLarge
                  ? 'border-red-500 bg-hover'
                  : 'border-control-strong bg-hover'
              }`}
              aria-invalid={rangeTooLarge}
            />
          </div>
          {rangeTooLarge && (
            <p className="text-xs text-red-600 dark:text-red-400" role="alert">
              최대 {DASHBOARD_RANGE_MAX_DAYS}일까지 선택 가능 (현재 {customDays}일)
            </p>
          )}
        </div>
      )}
    </div>
  );
}
