'use client';

import { useEffect, useState } from 'react';
import type { ActivityMemberDto, DerivedStatus } from '@campfire/shared';
import { Avatar } from '@/components/ui/Avatar';

interface CurrentLocationCardProps {
  member: ActivityMemberDto;
}

const STATUS_DOT_COLOR: Record<DerivedStatus, string> = {
  ONLINE: 'bg-green-500',
  IDLE: 'bg-yellow-500',
  DND: 'bg-red-500',
  INVISIBLE: 'bg-zinc-500',
  OFFLINE: 'bg-zinc-500',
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

/**
 * 한국어 "X시간 Y분" / "X분" / "0분" 포맷.
 * 누적 ms → "오늘 누적 X시간 Y분".
 */
export function formatKoreanDuration(ms: number): string {
  if (ms < 60_000) return '0분';
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}분`;
  if (minutes === 0) return `${hours}시간`;
  return `${hours}시간 ${minutes}분`;
}

/**
 * 체류 시간 = now - startedAt. "X분째" / "X시간 Y분".
 */
export function formatDwellElapsed(startedAt: string, now: Date): string {
  const diffMs = now.getTime() - new Date(startedAt).getTime();
  if (diffMs < 60_000) return '방금';
  const totalMinutes = Math.floor(diffMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}분째`;
  if (minutes === 0) return `${hours}시간`;
  return `${hours}시간 ${minutes}분`;
}

/**
 * ISO → 상대 시간 한글 표현. "방금" / "X분 전" / "X시간 전" / "X일 전".
 */
export function formatRelativeTimeKr(iso: string | null, now: Date): string {
  if (!iso) return '-';
  const diffMs = now.getTime() - new Date(iso).getTime();
  if (diffMs < 60_000) return '방금';
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}시간 전`;
  const days = Math.floor(hours / 24);
  return `${days}일 전`;
}

/**
 * Phase 4b: 멤버 현재 위치 카드.
 *
 * - currentLocation.type === null / 'DM' → "활동 없음" (DM 미표시 정책).
 * - 활성 dwell이면 📍 라벨 + 체류 시간 표시.
 * - 오늘 누적 + 마지막 활동 항상 표시.
 * - derivedStatus → status dot 색.
 */
export function CurrentLocationCard({ member }: CurrentLocationCardProps) {
  // 체류/마지막활동 시간 보간을 위해 1초마다 갱신.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const loc = member.currentLocation;
  const hasActiveLocation =
    loc.type !== null && loc.type !== 'DM' && loc.startedAt !== null;

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-[#202225] bg-[#2c2e35] p-3">
      <div className="flex items-center gap-2">
        <div className="relative">
          <Avatar userId={member.userId} name={member.name} avatarUrl={member.avatarUrl} size="sm" />
          <span
            data-testid="status-dot"
            className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#2c2e35] ${STATUS_DOT_COLOR[member.derivedStatus]}`}
            aria-label={STATUS_LABEL[member.derivedStatus]}
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium text-white">{member.name}</span>
            <span className="rounded bg-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-300">
              {ROLE_LABEL[member.role]}
            </span>
          </div>
        </div>
      </div>

      <div className="text-xs">
        {hasActiveLocation ? (
          <div className="text-zinc-200">
            <span aria-hidden="true">📍 </span>
            <span className="font-medium">{loc.targetLabel ?? ''}</span>
            <span className="ml-1 text-zinc-400">
              ({formatDwellElapsed(loc.startedAt as string, now)})
            </span>
          </div>
        ) : (
          <div className="text-zinc-500">활동 없음</div>
        )}
      </div>

      <div className="flex flex-col gap-0.5 border-t border-[#202225] pt-2 text-[11px] text-zinc-400">
        <div>
          오늘 누적 <span className="text-zinc-200">{formatKoreanDuration(member.activeMs)}</span>
        </div>
        <div>
          마지막 활동 <span className="text-zinc-200">{formatRelativeTimeKr(member.lastActivityAt, now)}</span>
        </div>
      </div>
    </div>
  );
}
