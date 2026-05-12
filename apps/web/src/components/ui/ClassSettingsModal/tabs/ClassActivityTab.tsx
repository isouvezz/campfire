'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { Loader2 } from 'lucide-react';
import type { ActivityMemberDto } from '@campfire/shared';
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

interface Props {
  classId: string;
}

export function ClassActivityTab({ classId }: Props) {
  const [members, setMembers] = useState<ActivityMemberDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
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
              className="flex items-center gap-3 rounded-lg border border-[#202225] bg-[#2c2e35] p-3"
            >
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
            </li>
          );
        })}
      </ul>
    </div>
  );
}
