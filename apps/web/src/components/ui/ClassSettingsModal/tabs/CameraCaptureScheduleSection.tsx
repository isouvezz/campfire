'use client';

import { Info } from 'lucide-react';
import { holidaysForYear, type CaptureScheduleRule } from '@campfire/shared';
import { ScheduleRulesEditor, STARTER_RULE } from './ScheduleRulesEditor';

// "2026-09-25" → "9/25"
const ymdToMd = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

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
  const holidayYear = new Date().getFullYear();
  function toggleEnabled(checked: boolean) {
    onEnabledChange(checked);
    // 켤 때 스케줄이 비어 있으면 시작 예시 1개 자동 추가
    if (checked && schedule.length === 0) onScheduleChange([{ ...STARTER_RULE }]);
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

          <ScheduleRulesEditor rules={schedule} onChange={onScheduleChange} />

          <div className="flex items-center gap-1.5 border-t border-zinc-700/50 pt-3">
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={excludeHolidays} onChange={(e) => onExcludeHolidaysChange(e.target.checked)} className="h-4 w-4 accent-orange-500" />
              <span className="text-sm text-zinc-200">공휴일 제외(한국 공휴일 자동)</span>
            </label>
            <span tabIndex={0} className="group relative inline-flex cursor-help text-zinc-500 hover:text-zinc-300 focus:text-zinc-300 focus:outline-none" aria-label={`자동 제외되는 ${holidayYear}년 한국 공휴일 보기`}>
              <Info size={14} aria-hidden="true" />
              <div role="tooltip" className="invisible absolute bottom-full left-1/2 z-50 mb-1.5 max-h-64 w-52 -translate-x-1/2 overflow-auto rounded-md border border-zinc-700 bg-zinc-900 p-2.5 text-[11px] text-zinc-300 opacity-0 shadow-lg transition-opacity group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100">
                <p className="mb-1.5 font-medium text-zinc-200">{holidayYear}년 자동 제외 공휴일</p>
                <ul className="space-y-1">
                  {holidaysForYear(holidayYear).map((h) => (
                    <li key={h.date} className="flex gap-2">
                      <span className="w-9 shrink-0 tabular-nums text-zinc-500">{ymdToMd(h.date)}</span>
                      <span>{h.name}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </span>
          </div>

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
