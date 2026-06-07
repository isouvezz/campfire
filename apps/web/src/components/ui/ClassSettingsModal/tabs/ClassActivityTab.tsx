'use client';

import { useEffect, useMemo, useState, useCallback } from 'react';
import { Loader2, Search } from 'lucide-react';
import type { ActivityMemberDto } from '@campfire/shared';
import { useSocket } from '@/features/chat/hooks/useSocket';
import { useClassRoom } from '@/hooks/useClassRoom';
import { useDwellUpdate } from '@/hooks/useDwellUpdate';
import {
  sortMembers,
  filterMembersByName,
  summarizeStatuses,
  type SortKey,
  type SortDir,
} from './ClassActivityTab/_lib';
import { MemberActivityTable } from './ClassActivityTab/MemberActivityTable';

interface Props {
  classId: string;
}

/** 컬럼 클릭 시 기본 방향: 이름/상태는 오름차순, 누적/최근활동은 내림차순(많은·최근 먼저). */
const DEFAULT_DIR: Record<SortKey, SortDir> = {
  status: 'asc',
  name: 'asc',
  activeMs: 'desc',
  lastActivityAt: 'desc',
};

export function ClassActivityTab({ classId }: Props) {
  const [members, setMembers] = useState<ActivityMemberDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('status');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  // Phase 4b: socket wire — class room join + dwell:update broadcast 수신.
  const { socket } = useSocket();
  useClassRoom(socket, classId);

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

  // 30초마다 refresh (누적시간 sync + dwell label 보정).
  useEffect(() => {
    const interval = setInterval(() => { void fetchData(); }, 30 * 1000);
    return () => clearInterval(interval);
  }, [fetchData]);

  // 체류/마지막활동 라벨 보간용 단일 공유 타이머(분 단위 표시 → 30초 tick).
  // 행마다 타이머를 두지 않아 멤버 수가 많아도 타이머 1개.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30 * 1000);
    return () => clearInterval(id);
  }, []);

  // Phase 4b: dwell:update broadcast → liveLocations Map으로 realtime overlay.
  const initialMembers = useMemo(
    () =>
      (members ?? []).map((m) => ({
        userId: m.userId,
        currentLocation: m.currentLocation,
      })),
    [members],
  );
  const liveLocations = useDwellUpdate(initialMembers);

  const mergedMembers = useMemo(() => {
    if (!members) return null;
    return members.map((m) => ({
      ...m,
      currentLocation: liveLocations.get(m.userId) ?? m.currentLocation,
    }));
  }, [members, liveLocations]);

  const summary = useMemo(
    () => (mergedMembers ? summarizeStatuses(mergedMembers) : { online: 0, idle: 0, offline: 0 }),
    [mergedMembers],
  );

  const visibleMembers = useMemo(() => {
    if (!mergedMembers) return [];
    return sortMembers(filterMembersByName(mergedMembers, query), sortKey, sortDir);
  }, [mergedMembers, query, sortKey, sortDir]);

  const handleSort = useCallback((key: SortKey) => {
    setSortKey((prevKey) => {
      if (prevKey === key) {
        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
        return prevKey;
      }
      setSortDir(DEFAULT_DIR[key]);
      return key;
    });
  }, []);

  if (error) {
    return <div className="p-4 text-sm text-red-600 dark:text-red-400">{error}</div>;
  }
  if (mergedMembers === null) {
    return (
      <div className="flex items-center justify-center p-12 text-subtle-foreground">
        <Loader2 className="mr-2 animate-spin" size={16} /> 불러오는 중...
      </div>
    );
  }
  if (mergedMembers.length === 0) {
    return <div className="p-4 text-sm text-muted-foreground">수강생이 아직 없습니다.</div>;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-foreground-strong">수강생 현황</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">오늘 (KST) 기준 활동 통계. 30초마다 자동 갱신됩니다.</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground" aria-label="상태 요약">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-green-500" aria-hidden /> {summary.online}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-yellow-500" aria-hidden /> {summary.idle}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-subtle-foreground" aria-hidden /> {summary.offline}
            </span>
          </div>
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-subtle-foreground" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="이름 검색"
              aria-label="수강생 이름 검색"
              className="w-40 rounded-lg bg-surface-panel py-1.5 pl-7 pr-2 text-xs text-foreground-strong placeholder-faint-foreground focus:outline-none focus:ring-1 focus:ring-orange-500"
            />
          </div>
        </div>
      </div>

      <MemberActivityTable
        members={visibleMembers}
        sortKey={sortKey}
        sortDir={sortDir}
        onSort={handleSort}
        now={now}
      />
    </div>
  );
}
