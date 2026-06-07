'use client';

import { Loader2 } from 'lucide-react';
import type { MemberActivityDetailDto } from '@campfire/shared';
import { formatMinutes, barWidthPercent, formatKstDateTime } from './_lib';

export type MemberDetailState = MemberActivityDetailDto | 'loading' | 'error' | undefined;

interface Props {
  state: MemberDetailState;
}

export function MemberDetailPanel({ state }: Props) {
  if (state === undefined || state === 'loading') {
    return (
      <div className="flex items-center gap-2 border-t border-border-strong bg-background px-3 py-2 text-xs text-subtle-foreground">
        <Loader2 className="animate-spin" size={12} /> 상세 정보 불러오는 중...
      </div>
    );
  }
  if (state === 'error') {
    return (
      <div className="border-t border-border-strong bg-background px-3 py-2 text-xs text-red-600 dark:text-red-400">
        상세 정보 로드 실패
      </div>
    );
  }

  const maxActivity = state.daily.reduce((m, d) => Math.max(m, d.activityMs), 0);

  return (
    <div className="space-y-3 border-t border-border-strong bg-background px-3 py-3">
      <div>
        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-subtle-foreground">
          일별 채팅 ({state.range.totalDays}일)
        </div>
        <ul className="space-y-0.5">
          {state.daily.map((d) => (
            <li key={d.date} className="grid grid-cols-[80px_1fr_80px] items-center gap-2 text-[11px]">
              <span className="text-muted-foreground">
                {d.date.slice(5)}
                {d.attended && <span className="ml-1 text-green-500">●</span>}
              </span>
              <div className="h-2 overflow-hidden rounded bg-hover">
                <div
                  className="h-full bg-orange-500/70 transition-all"
                  style={{ width: `${barWidthPercent(d.activityMs, maxActivity)}%` }}
                />
              </div>
              <span className="text-right text-muted-foreground">
                {formatMinutes(d.activityMs)}
                {d.messageCount > 0 && <span className="ml-1 text-faint-foreground">·{d.messageCount}msg</span>}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {state.channels.length > 0 && (
        <div>
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-subtle-foreground">
            채널별 활동
          </div>
          <table className="w-full text-[11px]">
            <thead className="text-subtle-foreground">
              <tr>
                <th className="text-left">채널</th>
                <th className="text-right">시간</th>
                <th className="text-right">메시지</th>
              </tr>
            </thead>
            <tbody>
              {state.channels.map((c) => (
                <tr key={c.channelId} className="text-muted-foreground">
                  <td className="truncate">#{c.channelName}</td>
                  <td className="text-right">{formatMinutes(c.dwellMs)}</td>
                  <td className="text-right">{c.messageCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {state.videoSessions.length > 0 && (
        <div>
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-subtle-foreground">
            최근 비디오 세션 ({state.videoSessions.length}개)
          </div>
          <ul className="space-y-0.5">
            {state.videoSessions.map((v, idx) => (
              <li key={idx} className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>{formatKstDateTime(v.startedAt)}</span>
                <span>{formatMinutes(v.durationMs)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {state.channels.length === 0 && state.videoSessions.length === 0 && (
        <div className="text-[11px] text-subtle-foreground">
          채널/비디오 활동이 없습니다.
        </div>
      )}
    </div>
  );
}
