'use client';

import type { ScheduleValue } from './_lib';

interface Props {
  value: ScheduleValue;
  onChange: (v: ScheduleValue) => void;
}

const DAYS = [
  { idx: 0, label: '일' },
  { idx: 1, label: '월' },
  { idx: 2, label: '화' },
  { idx: 3, label: '수' },
  { idx: 4, label: '목' },
  { idx: 5, label: '금' },
  { idx: 6, label: '토' },
];

export function ScheduleInput({ value, onChange }: Props) {
  function toggleDay(idx: number) {
    const has = value.days.includes(idx);
    const next = has ? value.days.filter((d) => d !== idx) : [...value.days, idx];
    onChange({ ...value, days: next });
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {(['daily', 'weekly'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => onChange({ ...value, freq: f })}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              value.freq === f
                ? 'border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-200'
                : 'border-control bg-hover text-muted-foreground hover:border-control-strong hover:text-foreground-bright'
            }`}
          >
            {f === 'daily' ? '매일' : '특정 요일'}
          </button>
        ))}
      </div>

      {value.freq === 'weekly' && (
        <div className="flex gap-1">
          {DAYS.map((d) => {
            const active = value.days.includes(d.idx);
            return (
              <button
                key={d.idx}
                type="button"
                onClick={() => toggleDay(d.idx)}
                className={`h-9 w-9 rounded-lg border text-xs font-medium transition-colors ${
                  active
                    ? 'border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-200'
                    : 'border-control bg-hover text-muted-foreground hover:border-control-strong hover:text-foreground-bright'
                }`}
              >
                {d.label}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground">시간</span>
        <input
          type="time"
          value={`${String(value.hour).padStart(2, '0')}:${String(value.minute).padStart(2, '0')}`}
          onChange={(e) => {
            const [hStr, mStr] = e.target.value.split(':');
            const hour = Math.max(0, Math.min(23, Number(hStr ?? '0')));
            const minute = Math.max(0, Math.min(59, Number(mStr ?? '0')));
            onChange({ ...value, hour, minute });
          }}
          className="rounded-lg bg-hover px-3 py-1.5 text-sm text-foreground-strong focus:outline-none focus:ring-1 focus:ring-orange-500"
        />
        <span className="text-[10px] text-faint-foreground">(KST)</span>
      </div>
    </div>
  );
}
