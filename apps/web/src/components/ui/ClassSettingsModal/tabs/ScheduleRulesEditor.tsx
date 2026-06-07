'use client';

import type { CaptureScheduleRule } from '@campfire/shared';

const DAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'];
export const STARTER_RULE: CaptureScheduleRule = { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' };

interface Props {
  rules: CaptureScheduleRule[];
  onChange: (v: CaptureScheduleRule[]) => void;
}

export function ScheduleRulesEditor({ rules, onChange }: Props) {
  function updateRule(i: number, patch: Partial<CaptureScheduleRule>) {
    onChange(rules.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }
  function toggleDay(i: number, day: number) {
    const r = rules[i]!;
    const days = r.days.includes(day) ? r.days.filter((d) => d !== day) : [...r.days, day].sort((a, b) => a - b);
    updateRule(i, { days });
  }
  return (
    <>
      {rules.map((rule, i) => (
        <div key={i} className="space-y-2 rounded-md bg-modal/50 p-2.5">
          <div className="flex flex-wrap gap-1">
            {DAY_LABELS.map((label, d) => (
              <button key={d} type="button" onClick={() => toggleDay(i, d)}
                className={`h-7 w-7 rounded text-xs ${rule.days.includes(d) ? 'bg-orange-600 text-white' : 'bg-control text-muted-foreground'}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <input type="time" value={rule.start} onChange={(e) => updateRule(i, { start: e.target.value })}
              className="rounded bg-hover px-2 py-1 text-sm text-foreground-strong" />
            <span className="text-subtle-foreground">~</span>
            <input type="time" value={rule.end} onChange={(e) => updateRule(i, { end: e.target.value })}
              className="rounded bg-hover px-2 py-1 text-sm text-foreground-strong" />
            <button type="button" onClick={() => onChange(rules.filter((_, idx) => idx !== i))}
              className="ml-auto rounded px-2 py-1 text-xs text-muted-foreground hover:text-red-600 dark:hover:text-red-300">삭제</button>
          </div>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...rules, { ...STARTER_RULE }])}
        className="rounded-md bg-control px-3 py-1.5 text-xs font-medium text-foreground-strong hover:bg-control-strong">+ 시간대 추가</button>
    </>
  );
}
