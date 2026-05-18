'use client';

import { useEffect, useMemo, useState, useCallback } from 'react';
import { Loader2 } from 'lucide-react';
import type { ActivityMemberDto } from '@campfire/shared';
import { CurrentLocationCard } from '@/components/ui/CurrentLocationCard';
import { useSocket } from '@/features/chat/hooks/useSocket';
import { useClassRoom } from '@/hooks/useClassRoom';
import { useDwellUpdate } from '@/hooks/useDwellUpdate';
import { sortMembers } from './ClassActivityTab/_lib';

interface Props {
  classId: string;
}

export function ClassActivityTab({ classId }: Props) {
  const [members, setMembers] = useState<ActivityMemberDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  if (error) {
    return <div className="p-4 text-sm text-red-400">{error}</div>;
  }
  if (mergedMembers === null) {
    return (
      <div className="flex items-center justify-center p-12 text-zinc-500">
        <Loader2 className="mr-2 animate-spin" size={16} /> 불러오는 중...
      </div>
    );
  }
  if (mergedMembers.length === 0) {
    return <div className="p-4 text-sm text-zinc-400">수강생이 아직 없습니다.</div>;
  }

  // 정렬은 status 기준 (idle > online > dnd > offline). 카드 grid로만 변경, 로직 보존.
  const sorted = sortMembers(mergedMembers);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold text-white">수강생 현황</h3>
        <p className="mt-1 text-xs text-zinc-400">
          오늘 (KST) 기준 활동 통계. 30초마다 자동 갱신됩니다.
        </p>
      </div>
      <div
        className="grid gap-3"
        style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}
        role="list"
        aria-label="수강생 현재 위치 목록"
      >
        {sorted.map((m) => (
          <div key={m.userId} role="listitem">
            <CurrentLocationCard member={m} />
          </div>
        ))}
      </div>
    </div>
  );
}
