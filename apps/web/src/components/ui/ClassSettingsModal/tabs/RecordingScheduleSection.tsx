'use client';

import type { CaptureScheduleRule } from '@campfire/shared';
import { ScheduleRulesEditor } from './ScheduleRulesEditor';

interface Props {
  schedule: CaptureScheduleRule[];
  onScheduleChange: (v: CaptureScheduleRule[]) => void;
}

export function RecordingScheduleSection({ schedule, onScheduleChange }: Props) {
  return (
    <div>
      <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">강의 녹화 시간</label>
      <div className="space-y-3 rounded-lg bg-surface-panel p-3">
        <p className="text-[11px] text-subtle-foreground">
          비워두면 기존처럼 방이 비면 녹화가 종료됩니다. 시간대를 넣으면 그 창에서만 녹화하고, 창이 끝나면 자동으로 종료합니다.
        </p>
        <ScheduleRulesEditor rules={schedule} onChange={onScheduleChange} />
      </div>
    </div>
  );
}
