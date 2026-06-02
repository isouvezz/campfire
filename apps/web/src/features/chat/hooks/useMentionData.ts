'use client';

import { useEffect, useState } from 'react';
import type { MentionUser, MentionGroup } from '../lib/mention-match';

interface MentionData { members: MentionUser[]; groups: MentionGroup[] }

// 클래스별 멤버·그룹 프리로드 캐시 — 멘션 팝업이 매 글자 서버 fetch하던 걸 제거하고
// 채널 진입 시 1회 받아 클라이언트에서 즉시 필터(슬랙·디스코드식)하게 한다.
const TTL_MS = 120_000;
const cache = new Map<string, { data: MentionData; ts: number }>();

async function load(classId: string): Promise<MentionData> {
  const [u, g] = await Promise.all([
    fetch(`/api/v1/users/search?q=&classId=${classId}`).then((r) => (r.ok ? r.json() : { data: [] })).catch(() => ({ data: [] })),
    fetch(`/api/v1/classes/${classId}/groups/suggestions?q=`).then((r) => (r.ok ? r.json() : { data: [] })).catch(() => ({ data: [] })),
  ]);
  return { members: u.data ?? [], groups: g.data ?? [] };
}

/**
 * 멘션 후보(멤버·그룹) 프리로드. 클래스 변경 시 1회 fetch + 모듈 캐시(TTL 2분).
 * ChatInput에서 호출해 채널 진입 시 미리 받아두면 첫 @ 입력도 즉시 결과 노출.
 */
export function useMentionData(classId: string | null): MentionData {
  const [data, setData] = useState<MentionData>(() => {
    if (!classId) return { members: [], groups: [] };
    const c = cache.get(classId);
    return c ? c.data : { members: [], groups: [] };
  });

  useEffect(() => {
    if (!classId) { setData({ members: [], groups: [] }); return; }
    const cached = cache.get(classId);
    if (cached && Date.now() - cached.ts < TTL_MS) { setData(cached.data); return; }
    let cancelled = false;
    void load(classId).then((d) => {
      if (cancelled) return;
      cache.set(classId, { data: d, ts: Date.now() });
      setData(d);
    });
    return () => { cancelled = true; };
  }, [classId]);

  return data;
}
