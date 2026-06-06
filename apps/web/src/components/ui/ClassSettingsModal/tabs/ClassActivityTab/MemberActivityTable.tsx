'use client';

import { ArrowDown, ArrowUp } from 'lucide-react';
import type { ActivityMemberDto, DerivedStatus } from '@campfire/shared';
import { Avatar } from '@/components/ui/Avatar';
import {
  type SortKey,
  type SortDir,
  formatKoreanDuration,
  formatDwellElapsed,
  formatRelativeTimeKr,
} from './_lib';

const STATUS_DOT_COLOR: Record<DerivedStatus, string> = {
  ONLINE: 'bg-green-500',
  IDLE: 'bg-yellow-500',
  DND: 'bg-red-500',
  INVISIBLE: 'bg-subtle-foreground',
  OFFLINE: 'bg-subtle-foreground',
};

const STATUS_LABEL: Record<DerivedStatus, string> = {
  ONLINE: '온라인',
  IDLE: '자리비움',
  DND: '방해금지',
  INVISIBLE: '숨김',
  OFFLINE: '오프라인',
};

const ROLE_LABEL: Record<ActivityMemberDto['role'], string> = {
  INSTRUCTOR: '강사',
  ASSISTANT: '보조강사',
  MANAGER: '매니저',
  MENTOR: '멘토',
  STUDENT: '학생',
};

interface MemberActivityTableProps {
  /** 이미 정렬·필터된 멤버 목록. */
  members: ActivityMemberDto[];
  sortKey: SortKey;
  sortDir: SortDir;
  onSort: (key: SortKey) => void;
  /** 체류/마지막활동 라벨 보간용 공유 시각. */
  now: Date;
}

interface SortHeaderProps {
  label: string;
  sortable?: SortKey;
  align?: 'left' | 'right';
  sortKey: SortKey;
  sortDir: SortDir;
  onSort: (key: SortKey) => void;
}

function SortHeader({ label, sortable, align = 'left', sortKey, sortDir, onSort }: SortHeaderProps) {
  const active = sortable !== undefined && sortKey === sortable;
  const ariaSort = active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none';
  return (
    <th
      scope="col"
      aria-sort={sortable ? ariaSort : undefined}
      className={`whitespace-nowrap px-2 py-1.5 text-[11px] font-medium uppercase tracking-wider text-subtle-foreground ${align === 'right' ? 'text-right' : 'text-left'}`}
    >
      {sortable ? (
        <button
          type="button"
          onClick={() => onSort(sortable)}
          className={`inline-flex items-center gap-1 hover:text-hover-foreground ${align === 'right' ? 'flex-row-reverse' : ''} ${active ? 'text-foreground-bright' : ''}`}
        >
          <span>{label}</span>
          {active &&
            (sortDir === 'asc' ? <ArrowUp size={11} aria-hidden /> : <ArrowDown size={11} aria-hidden />)}
        </button>
      ) : (
        label
      )}
    </th>
  );
}

function MemberRow({ member, now }: { member: ActivityMemberDto; now: Date }) {
  const loc = member.currentLocation;
  const hasActiveLocation = loc.type !== null && loc.type !== 'DM' && loc.startedAt !== null;

  return (
    <tr className="border-t border-border-strong hover:bg-white/[0.03]">
      {/* 상태 */}
      <td className="whitespace-nowrap px-2 py-1.5">
        <span className="inline-flex items-center gap-1.5">
          <span
            data-testid="status-dot"
            className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT_COLOR[member.derivedStatus]}`}
            aria-label={STATUS_LABEL[member.derivedStatus]}
          />
          <span className="text-xs text-muted-foreground">{STATUS_LABEL[member.derivedStatus]}</span>
        </span>
      </td>

      {/* 수강생 */}
      <td className="px-2 py-1.5">
        <span className="flex items-center gap-2">
          <Avatar userId={member.userId} name={member.name} avatarUrl={member.avatarUrl} size="xs" />
          <span className="truncate text-sm text-foreground-strong">{member.name}</span>
          <span className="shrink-0 rounded bg-control px-1.5 py-0.5 text-[10px] text-hover-foreground">
            {ROLE_LABEL[member.role]}
          </span>
        </span>
      </td>

      {/* 현재 위치 */}
      <td className="px-2 py-1.5 text-xs">
        {hasActiveLocation ? (
          <span className="text-foreground-bright">
            <span aria-hidden="true">📍 </span>
            <span className="font-medium">{loc.targetLabel ?? ''}</span>
            <span className="ml-1 text-muted-foreground">({formatDwellElapsed(loc.startedAt as string, now)})</span>
          </span>
        ) : (
          <span className="text-subtle-foreground">활동 없음</span>
        )}
      </td>

      {/* 오늘 누적 */}
      <td className="whitespace-nowrap px-2 py-1.5 text-right text-xs text-foreground-bright">
        {formatKoreanDuration(member.activeMs)}
      </td>

      {/* 마지막 활동 */}
      <td className="whitespace-nowrap px-2 py-1.5 text-right text-xs text-muted-foreground">
        {formatRelativeTimeKr(member.lastActivityAt, now)}
      </td>
    </tr>
  );
}

/**
 * 수강생 현황 조밀한 표. 멤버당 1행.
 * 정렬·필터는 상위(ClassActivityTab)에서 처리하고 결과를 받아 렌더(presentational).
 */
export function MemberActivityTable({ members, sortKey, sortDir, onSort, now }: MemberActivityTableProps) {
  if (members.length === 0) {
    return <div className="p-4 text-sm text-muted-foreground">조건에 맞는 수강생이 없습니다.</div>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <SortHeader label="상태" sortable="status" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
            <SortHeader label="수강생" sortable="name" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
            <SortHeader label="현재 위치" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
            <SortHeader label="오늘 누적" sortable="activeMs" align="right" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
            <SortHeader label="마지막 활동" sortable="lastActivityAt" align="right" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <MemberRow key={m.userId} member={m} now={now} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
