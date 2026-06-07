'use client';

import { Info } from 'lucide-react';
import { holidaysForYear, type CaptureScheduleRule, type CaptureExclusion } from '@campfire/shared';
import { ScheduleRulesEditor, STARTER_RULE } from './ScheduleRulesEditor';

// "2026-09-25" → "9/25"
const ymdToMd = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
// 오늘(KST) YYYY-MM-DD
const todayKst = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

interface Props {
  enabled: boolean;
  onEnabledChange: (v: boolean) => void;
  schedule: CaptureScheduleRule[];
  onScheduleChange: (v: CaptureScheduleRule[]) => void;
  excludeHolidays: boolean;
  onExcludeHolidaysChange: (v: boolean) => void;
  exclusions: CaptureExclusion[];
  onExclusionsChange: (v: CaptureExclusion[]) => void;
}

export function CameraCaptureScheduleSection({
  enabled, onEnabledChange, schedule, onScheduleChange,
  excludeHolidays, onExcludeHolidaysChange, exclusions, onExclusionsChange,
}: Props) {
  const holidayYear = new Date().getFullYear();
  function toggleEnabled(checked: boolean) {
    onEnabledChange(checked);
    // 켤 때 스케줄이 비어 있으면 시작 예시 1개 자동 추가
    if (checked && schedule.length === 0) onScheduleChange([{ ...STARTER_RULE }]);
  }
  const updateExclusion = (i: number, next: CaptureExclusion) =>
    onExclusionsChange(exclusions.map((x, idx) => (idx === i ? next : x)));
  const removeExclusion = (i: number) => onExclusionsChange(exclusions.filter((_, idx) => idx !== i));

  return (
    <div>
      <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">카메라 자동 캡쳐</label>
      <label className="flex cursor-pointer items-center gap-3 rounded-lg bg-surface-panel p-3">
        <input type="checkbox" checked={enabled} onChange={(e) => toggleEnabled(e.target.checked)} className="h-4 w-4 accent-orange-500" />
        <span className="text-sm text-foreground-bright">이 클래스에서 카메라 자동 시작·출석 캡쳐 사용</span>
      </label>

      {enabled && (
        <div className="mt-3 space-y-3 rounded-lg bg-surface-panel p-3">
          <p className="text-[11px] text-subtle-foreground">규칙이 없으면 캡쳐하지 않습니다. 각 규칙의 요일·시간대에만 캡쳐합니다.</p>

          <ScheduleRulesEditor rules={schedule} onChange={onScheduleChange} />

          <div className="flex items-center gap-1.5 border-t border-control/50 pt-3">
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={excludeHolidays} onChange={(e) => onExcludeHolidaysChange(e.target.checked)} className="h-4 w-4 accent-orange-500" />
              <span className="text-sm text-foreground-bright">공휴일 제외(한국 공휴일 자동)</span>
            </label>
            <span tabIndex={0} className="group relative inline-flex cursor-help text-subtle-foreground hover:text-hover-foreground focus:text-hover-foreground focus:outline-none" aria-label={`자동 제외되는 ${holidayYear}년 한국 공휴일 보기`}>
              <Info size={14} aria-hidden="true" />
              <div role="tooltip" className="invisible absolute bottom-full left-1/2 z-50 mb-1.5 max-h-64 w-52 -translate-x-1/2 overflow-auto rounded-md border border-control bg-modal p-2.5 text-[11px] text-hover-foreground opacity-0 shadow-lg transition-opacity group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100">
                <p className="mb-1.5 font-medium text-foreground-bright">{holidayYear}년 자동 제외 공휴일</p>
                <ul className="space-y-1">
                  {holidaysForYear(holidayYear).map((h) => (
                    <li key={h.date} className="flex gap-2">
                      <span className="w-9 shrink-0 tabular-nums text-subtle-foreground">{ymdToMd(h.date)}</span>
                      <span>{h.name}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </span>
          </div>

          {/* 제외일 — 공휴일 체크와 무관하게 항상 적용. 종일 또는 그 날 특정 시간대만 제외. */}
          <div className="space-y-2 border-t border-control/50 pt-3">
            <p className="text-[11px] text-subtle-foreground">캡쳐 제외일 (개강일·휴강일 등). 종일 또는 특정 시간대만 제외할 수 있어요.</p>
            {exclusions.map((ex, i) => {
              const isTimed = ex.start != null;
              const invalidRange = isTimed && !!ex.start && !!ex.end && ex.start >= ex.end;
              return (
                <div key={i} className="space-y-2 rounded-md bg-hover/50 p-2">
                  <div className="flex items-center gap-2">
                    <input type="date" value={ex.date}
                      onChange={(e) => updateExclusion(i, { ...ex, date: e.target.value })}
                      className="rounded bg-hover px-2 py-1 text-sm text-foreground-strong" />
                    <button type="button" onClick={() => removeExclusion(i)}
                      className="ml-auto rounded px-2 py-1 text-xs text-muted-foreground hover:text-red-600 dark:hover:text-red-300">삭제</button>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-hover-foreground">
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <input type="radio" name={`excl-mode-${i}`} checked={!isTimed}
                        onChange={() => updateExclusion(i, { date: ex.date })} className="accent-orange-500" />
                      종일
                    </label>
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <input type="radio" name={`excl-mode-${i}`} checked={isTimed}
                        onChange={() => updateExclusion(i, { date: ex.date, start: ex.start ?? '09:00', end: ex.end ?? '18:00' })} className="accent-orange-500" />
                      시간 설정
                    </label>
                    {isTimed && (
                      <span className="flex items-center gap-1">
                        <input type="time" value={ex.start ?? ''}
                          onChange={(e) => updateExclusion(i, { ...ex, start: e.target.value })}
                          className="rounded bg-hover px-1.5 py-1 text-foreground-strong" />
                        <span className="text-subtle-foreground">~</span>
                        <input type="time" value={ex.end ?? ''}
                          onChange={(e) => updateExclusion(i, { ...ex, end: e.target.value })}
                          className="rounded bg-hover px-1.5 py-1 text-foreground-strong" />
                      </span>
                    )}
                  </div>
                  {invalidRange && <p className="text-[11px] text-red-600 dark:text-red-400">시작 시간이 종료 시간보다 빨라야 해요.</p>}
                </div>
              );
            })}
            <button type="button" onClick={() => onExclusionsChange([...exclusions, { date: todayKst() }])}
              className="rounded-md bg-control px-3 py-1.5 text-xs font-medium text-foreground-strong hover:bg-control-strong">+ 제외일 추가</button>
          </div>
        </div>
      )}
    </div>
  );
}
