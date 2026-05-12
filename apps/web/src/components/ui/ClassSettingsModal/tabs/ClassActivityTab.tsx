'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { Loader2 } from 'lucide-react';
import type { ActivityMemberDto, ChannelDwellDto } from '@campfire/shared';
import { Avatar } from '@/components/ui/Avatar';
import { sortMembers, formatDuration, formatRelativeTime, formatKstHmm } from './ClassActivityTab/_lib';

const STATUS_COLOR: Record<ActivityMemberDto['status'], string> = {
  online: 'bg-green-500',
  idle: 'bg-yellow-500',
  dnd: 'bg-red-500',
  offline: 'bg-zinc-500',
};

const STATUS_LABEL: Record<ActivityMemberDto['status'], string> = {
  online: '온라인',
  idle: '자리비움',
  dnd: '방해금지',
  offline: '오프라인',
};

const ROLE_LABEL: Record<ActivityMemberDto['role'], string> = {
  INSTRUCTOR: '강사',
  ASSISTANT: '보조강사',
  MANAGER: '매니저',
  MENTOR: '멘토',
  STUDENT: '학생',
};

type ChannelBreakdownState = ChannelDwellDto[] | 'loading' | 'error';

interface Props {
  classId: string;
}

export function ClassActivityTab({ classId }: Props) {
  const [members, setMembers] = useState<ActivityMemberDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [channelBreakdown, setChannelBreakdown] = useState<Map<string, ChannelBreakdownState>>(new Map());
  const membersRef = useRef<ActivityMemberDto[] | null>(null);
  membersRef.current = members;

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/classes/${classId}/activity`);
      if (!res.ok) {
        setError(`로드 실패 (${res.status})`);
        return;
      }
      const json = await res.json();
      setMembers(json.data.members);
      setError(null);
    } catch {
      setError('네트워크 오류');
    }
  }, [classId]);

  const fetchChannelBreakdown = useCallback(async (userId: string) => {
    setChannelBreakdown((prev) => new Map(prev).set(userId, 'loading'));
    try {
      const res = await fetch(`/api/v1/classes/${classId}/activity/members/${userId}/channels`);
      if (!res.ok) {
        setChannelBreakdown((prev) => new Map(prev).set(userId, 'error'));
        return;
      }
      const json = await res.json();
      setChannelBreakdown((prev) => new Map(prev).set(userId, json.data.channels));
    } catch {
      setChannelBreakdown((prev) => new Map(prev).set(userId, 'error'));
    }
  }, [classId]);

  const handleCardClick = useCallback((userId: string) => {
    if (expandedUserId === userId) {
      setExpandedUserId(null);
      return;
    }
    setExpandedUserId(userId);
    if (!channelBreakdown.has(userId)) {
      void fetchChannelBreakdown(userId);
    }
  }, [expandedUserId, channelBreakdown, fetchChannelBreakdown]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  // 30초마다 refresh (누적시간 sync)
  useEffect(() => {
    const interval = setInterval(() => { void fetchData(); }, 30 * 1000);
    return () => clearInterval(interval);
  }, [fetchData]);

  // 1초마다 now 갱신 — 현재 active한 사용자의 누적시간 보간 표시
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  if (error) {
    return <div className="p-4 text-sm text-red-400">{error}</div>;
  }
  if (members === null) {
    return (
      <div className="flex items-center justify-center p-12 text-zinc-500">
        <Loader2 className="mr-2 animate-spin" size={16} /> 불러오는 중...
      </div>
    );
  }
  if (members.length === 0) {
    return <div className="p-4 text-sm text-zinc-400">수강생이 아직 없습니다.</div>;
  }

  const sorted = sortMembers(members);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold text-white">수강생 현황</h3>
        <p className="mt-1 text-xs text-zinc-400">
          오늘 (KST) 기준 활동 통계. 30초마다 자동 갱신됩니다.
        </p>
      </div>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {sorted.map((m) => {
          // 현재 active한 사용자는 누적 시간을 1초마다 보간
          const interpolatedActiveMs = m.status !== 'offline' && m.lastActivityAt
            ? m.activeMs + Math.max(0, now.getTime() - new Date(m.lastActivityAt).getTime())
            : m.activeMs;

          return (
            <li
              key={m.userId}
              className={`flex flex-col gap-2 rounded-lg border border-[#202225] bg-[#2c2e35] p-3 cursor-pointer transition-colors hover:bg-[#34363c] ${expandedUserId === m.userId ? 'sm:col-span-2' : ''}`}
              onClick={() => handleCardClick(m.userId)}
              aria-expanded={expandedUserId === m.userId}
              role="button"
            >
              <div className="flex items-center gap-3">
                <div className="relative">
                  <Avatar userId={m.userId} name={m.name} avatarUrl={m.avatarUrl} size="md" />
                  <span
                    className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[#2c2e35] ${STATUS_COLOR[m.status]}`}
                    aria-label={STATUS_LABEL[m.status]}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-white">{m.name}</span>
                    <span className="rounded bg-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-300">
                      {ROLE_LABEL[m.role]}
                    </span>
                  </div>
                  {m.statusMessage && (
                    <div className="mt-0.5 truncate text-xs text-zinc-400">
                      {m.statusEmoji ? `${m.statusEmoji} ` : ''}{m.statusMessage}
                    </div>
                  )}
                  <div className="mt-1 flex gap-3 text-[11px] text-zinc-500">
                    <span title="오늘 누적 활동">⌛ {formatDuration(interpolatedActiveMs)}</span>
                    <span title="오늘 첫 진입">▶ {formatKstHmm(m.firstEnteredAt)}</span>
                    <span title="마지막 활동">⏱ {formatRelativeTime(m.lastActivityAt, now)}</span>
                  </div>
                </div>
              </div>
              {expandedUserId === m.userId && (
                <ChannelBreakdownSection state={channelBreakdown.get(m.userId)} />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ChannelBreakdownSection({ state }: { state: ChannelBreakdownState | undefined }) {
  if (state === undefined || state === 'loading') {
    return (
      <div className="mt-1 flex items-center gap-2 border-t border-[#202225] pt-2 text-xs text-zinc-500">
        <Loader2 className="animate-spin" size={12} /> 채널 통계 불러오는 중...
      </div>
    );
  }
  if (state === 'error') {
    return (
      <div className="mt-1 border-t border-[#202225] pt-2 text-xs text-red-400">
        채널 통계 로드 실패
      </div>
    );
  }
  if (state.length === 0) {
    return (
      <div className="mt-1 border-t border-[#202225] pt-2 text-xs text-zinc-400">
        오늘 활동한 채널이 없습니다.
      </div>
    );
  }
  return (
    <div className="mt-1 max-h-48 overflow-y-auto border-t border-[#202225] pt-2">
      <div className="mb-1 text-[11px] font-semibold text-zinc-400">오늘 채널별 시간</div>
      <ul className="space-y-1">
        {state.map((c) => (
          <li key={c.channelId} className="flex items-center justify-between text-xs">
            <span className="truncate text-zinc-300">
              <span className="text-zinc-500">#</span>{c.channelName}
            </span>
            <span className="ml-2 font-mono text-zinc-400">{formatDuration(c.durationMs)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
