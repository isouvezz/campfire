'use client';

import type { CaptureScheduleRule } from '@campfire/shared';

const DAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'];
export const STARTER_RULE: CaptureScheduleRule = { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' };

interface Props {
  enabled: boolean;
  onEnabledChange: (v: boolean) => void;
  schedule: CaptureScheduleRule[];
  onScheduleChange: (v: CaptureScheduleRule[]) => void;
  excludeHolidays: boolean;
  onExcludeHolidaysChange: (v: boolean) => void;
  manualHolidays: string[];
  onManualHolidaysChange: (v: string[]) => void;
}

export function CameraCaptureScheduleSection({
  enabled, onEnabledChange, schedule, onScheduleChange,
  excludeHolidays, onExcludeHolidaysChange, manualHolidays, onManualHolidaysChange,
}: Props) {
  function toggleEnabled(checked: boolean) {
    onEnabledChange(checked);
    // 켤 때 스케줄이 비어 있으면 시작 예시 1개 자동 추가
    if (checked && schedule.length === 0) onScheduleChange([{ ...STARTER_RULE }]);
  }
  function updateRule(i: number, patch: Partial<CaptureScheduleRule>) {
    onScheduleChange(schedule.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }
  function toggleDay(i: number, day: number) {
    const r = schedule[i]!;
    const days = r.days.includes(day) ? r.days.filter((d) => d !== day) : [...r.days, day].sort((a, b) => a - b);
    updateRule(i, { days });
  }

  return (
    <div>
      <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-400">카메라 자동 캡쳐</label>
      <label className="flex cursor-pointer items-center gap-3 rounded-lg bg-[#2c2e35] p-3">
        <input type="checkbox" checked={enabled} onChange={(e) => toggleEnabled(e.target.checked)} className="h-4 w-4 accent-orange-500" />
        <span className="text-sm text-zinc-200">이 클래스에서 카메라 자동 시작·출석 캡쳐 사용</span>
      </label>

      {enabled && (
        <div className="mt-3 space-y-3 rounded-lg bg-[#2c2e35] p-3">
          <p className="text-[11px] text-zinc-500">규칙이 없으면 캡쳐하지 않습니다. 각 규칙의 요일·시간대에만 캡쳐합니다.</p>

          {schedule.map((rule, i) => (
            <div key={i} className="space-y-2 rounded-md bg-zinc-900/50 p-2.5">
              <div className="flex flex-wrap gap-1">
                {DAY_LABELS.map((label, d) => (
                  <button key={d} type="button" onClick={() => toggleDay(i, d)}
                    className={`h-7 w-7 rounded text-xs ${rule.days.includes(d) ? 'bg-orange-600 text-white' : 'bg-zinc-700 text-zinc-400'}`}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input type="time" value={rule.start} onChange={(e) => updateRule(i, { start: e.target.value })}
                  className="rounded bg-zinc-800 px-2 py-1 text-sm text-white" />
                <span className="text-zinc-500">~</span>
                <input type="time" value={rule.end} onChange={(e) => updateRule(i, { end: e.target.value })}
                  className="rounded bg-zinc-800 px-2 py-1 text-sm text-white" />
                <button type="button" onClick={() => onScheduleChange(schedule.filter((_, idx) => idx !== i))}
                  className="ml-auto rounded px-2 py-1 text-xs text-zinc-400 hover:text-red-300">삭제</button>
              </div>
            </div>
          ))}

          <button type="button" onClick={() => onScheduleChange([...schedule, { ...STARTER_RULE }])}
            className="rounded-md bg-zinc-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-600">+ 시간대 추가</button>

          <label className="flex cursor-pointer items-center gap-2 border-t border-zinc-700/50 pt-3">
            <input type="checkbox" checked={excludeHolidays} onChange={(e) => onExcludeHolidaysChange(e.target.checked)} className="h-4 w-4 accent-orange-500" />
            <span className="text-sm text-zinc-200">공휴일 제외(한국 공휴일 자동)</span>
          </label>

          {excludeHolidays && (
            <div className="space-y-1.5">
              <p className="text-[11px] text-zinc-500">추가로 제외할 날짜(개강일·휴강일 등)</p>
              {manualHolidays.map((d, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input type="date" value={d}
                    onChange={(e) => onManualHolidaysChange(manualHolidays.map((x, idx) => (idx === i ? e.target.value : x)))}
                    className="rounded bg-zinc-800 px-2 py-1 text-sm text-white" />
                  <button type="button" onClick={() => onManualHolidaysChange(manualHolidays.filter((_, idx) => idx !== i))}
                    className="rounded px-2 py-1 text-xs text-zinc-400 hover:text-red-300">삭제</button>
                </div>
              ))}
              <button type="button" onClick={() => onManualHolidaysChange([...manualHolidays, ''])}
                className="rounded-md bg-zinc-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-600">+ 제외일 추가</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
