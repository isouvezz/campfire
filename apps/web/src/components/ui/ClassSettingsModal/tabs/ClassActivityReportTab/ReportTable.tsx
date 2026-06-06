'use client';

import { Fragment, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { ActivityReportMemberDto } from '@campfire/shared';
import { Avatar } from '@/components/ui/Avatar';
import { formatMinutes, computeAttendanceRate } from './_lib';
import { MemberDetailPanel, type MemberDetailState } from './MemberDetailPanel';

type SortKey = 'role' | 'activity' | 'message' | 'video' | 'attendance';
type SortDir = 'asc' | 'desc';

const ROLE_LABEL: Record<ActivityReportMemberDto['role'], string> = {
  INSTRUCTOR: '강사',
  ASSISTANT: '보조강사',
  MANAGER: '매니저',
  MENTOR: '멘토',
  STUDENT: '학생',
};

const ROLE_PRIORITY: Record<ActivityReportMemberDto['role'], number> = {
  INSTRUCTOR: 0,
  ASSISTANT: 1,
  MANAGER: 2,
  MENTOR: 3,
  STUDENT: 4,
};

interface Props {
  members: ActivityReportMemberDto[];
  totalDays: number;
  /** userId → detail state map (undefined = 미fetch) */
  detailMap: Map<string, MemberDetailState>;
  /** 현재 펼친 사용자 (null = 모두 collapse) */
  expandedUserId: string | null;
  /** 행 click handler — toggle expand */
  onRowClick: (userId: string) => void;
}

export function ReportTable({ members, totalDays, detailMap, expandedUserId, onRowClick }: Props) {
  const [sortKey, setSortKey] = useState<SortKey>('role');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  const sortedMembers = useMemo(() => {
    const arr = [...members];
    arr.sort((a, b) => {
      let diff = 0;
      if (sortKey === 'role') {
        diff = ROLE_PRIORITY[a.role] - ROLE_PRIORITY[b.role];
        if (diff === 0) diff = a.name.localeCompare(b.name, 'ko');
      } else if (sortKey === 'activity') {
        diff = a.activityMs - b.activityMs;
      } else if (sortKey === 'message') {
        diff = a.messageCount - b.messageCount;
      } else if (sortKey === 'video') {
        diff = a.videoMs - b.videoMs;
      } else if (sortKey === 'attendance') {
        diff = a.attendedDays - b.attendedDays;
      }
      return sortDir === 'asc' ? diff : -diff;
    });
    return arr;
  }, [members, sortKey, sortDir]);

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'role' ? 'asc' : 'desc');
    }
  }

  function SortIcon({ active, dir }: { active: boolean; dir: SortDir }) {
    if (!active) return null;
    return dir === 'asc' ? (
      <ChevronUp size={10} className="inline" />
    ) : (
      <ChevronDown size={10} className="inline" />
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-border-strong">
      <table className="w-full text-xs">
        <thead className="bg-surface-panel text-muted-foreground">
          <tr>
            <th
              className="cursor-pointer px-2 py-2 text-left font-semibold hover:text-foreground-strong"
              onClick={() => handleSort('role')}
            >
              이름 <SortIcon active={sortKey === 'role'} dir={sortDir} />
            </th>
            <th
              className="cursor-pointer px-2 py-2 text-right font-semibold hover:text-foreground-strong"
              onClick={() => handleSort('activity')}
              title="채팅 채널에 머문 시간 (비디오 강의 참여는 별도 컬럼)"
            >
              채팅 <SortIcon active={sortKey === 'activity'} dir={sortDir} />
            </th>
            <th
              className="cursor-pointer px-2 py-2 text-right font-semibold hover:text-foreground-strong"
              onClick={() => handleSort('message')}
            >
              메시지 <SortIcon active={sortKey === 'message'} dir={sortDir} />
            </th>
            <th
              className="cursor-pointer px-2 py-2 text-right font-semibold hover:text-foreground-strong"
              onClick={() => handleSort('video')}
            >
              비디오 <SortIcon active={sortKey === 'video'} dir={sortDir} />
            </th>
            <th className="px-2 py-2 text-left font-semibold">주요 채널</th>
            <th
              className="cursor-pointer px-2 py-2 text-right font-semibold hover:text-foreground-strong"
              onClick={() => handleSort('attendance')}
            >
              출석 <SortIcon active={sortKey === 'attendance'} dir={sortDir} />
            </th>
          </tr>
        </thead>
        <tbody>
          {sortedMembers.map((m) => {
            const isExpanded = expandedUserId === m.userId;
            return (
              <Fragment key={m.userId}>
                <tr
                  className="cursor-pointer border-t border-border-strong hover:bg-surface-panel/50"
                  onClick={() => onRowClick(m.userId)}
                  aria-expanded={isExpanded}
                >
                  <td className="px-2 py-2">
                    <div className="flex items-center gap-2">
                      <Avatar userId={m.userId} name={m.name} avatarUrl={m.avatarUrl} size="xs" />
                      <span className="truncate text-foreground-strong">{m.name}</span>
                      <span className="rounded bg-control px-1 py-0.5 text-[9px] text-muted-foreground">
                        {ROLE_LABEL[m.role]}
                      </span>
                    </div>
                  </td>
                  <td className="px-2 py-2 text-right text-hover-foreground">{formatMinutes(m.activityMs)}</td>
                  <td className="px-2 py-2 text-right text-hover-foreground">{m.messageCount}</td>
                  <td className="px-2 py-2 text-right text-hover-foreground">{formatMinutes(m.videoMs)}</td>
                  <td className="px-2 py-2 text-muted-foreground">
                    {m.topChannels.length === 0 ? (
                      <span className="text-faint-foreground">-</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {m.topChannels.map((c) => (
                          <span
                            key={c.channelId}
                            className="rounded bg-control/50 px-1 text-[10px]"
                          >
                            #{c.channelName} {formatMinutes(c.dwellMs)}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-2 py-2 text-right text-hover-foreground">
                    {m.attendedDays}/{totalDays}
                    <span className="ml-1 text-[10px] text-subtle-foreground">
                      ({computeAttendanceRate(m.attendedDays, totalDays)})
                    </span>
                  </td>
                </tr>
                {isExpanded && (
                  <tr>
                    <td colSpan={6} className="p-0">
                      <MemberDetailPanel state={detailMap.get(m.userId)} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
