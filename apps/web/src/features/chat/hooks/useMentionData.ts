'use client';

import { useEffect, useState } from 'react';
import type { MentionUser, MentionGroup, MentionChannel } from '../lib/mention-match';

interface MentionData { members: MentionUser[]; groups: MentionGroup[]; channels: MentionChannel[] }

// 클래스별 멤버·그룹 프리로드 캐시 — 멘션 팝업이 매 글자 서버 fetch하던 걸 제거하고
// 채널 진입 시 1회 받아 클라이언트에서 즉시 필터(슬랙·디스코드식)하게 한다.
const TTL_MS = 120_000;
const cache = new Map<string, { data: MentionData; ts: number }>();
// 진행 중 요청 dedup — 같은 클래스에서 동시 소비자(ChatInput + MessageList)가 각자 fetch하지 않도록 공유.
const inflight = new Map<string, Promise<MentionData>>();

async function load(classId: string): Promise<MentionData> {
  const [u, g, c] = await Promise.all([
    fetch(`/api/v1/users/search?q=&classId=${classId}`).then((r) => (r.ok ? r.json() : { data: [] })).catch(() => ({ data: [] })),
    fetch(`/api/v1/classes/${classId}/groups/suggestions?q=`).then((r) => (r.ok ? r.json() : { data: [] })).catch(() => ({ data: [] })),
    fetch(`/api/v1/classes/${classId}/channels`).then((r) => (r.ok ? r.json() : { data: [] })).catch(() => ({ data: [] })),
  ]);
  // 멘션 대상은 TEXT/ANNOUNCEMENT만(음성/DM 제외).
  const channels: MentionChannel[] = (c.data ?? [])
    .filter((ch: { type?: string }) => ch.type === 'TEXT' || ch.type === 'ANNOUNCEMENT')
    .map((ch: { id: string; name: string; type: string }) => ({ id: ch.id, name: ch.name, type: ch.type }));
  return { members: u.data ?? [], groups: g.data ?? [], channels };
}

/**
 * 멘션 후보(멤버·그룹) 프리로드. 클래스 변경 시 1회 fetch + 모듈 캐시(TTL 2분).
 * ChatInput에서 호출해 채널 진입 시 미리 받아두면 첫 @ 입력도 즉시 결과 노출.
 */
export function useMentionData(classId: string | null): MentionData {
  const [data, setData] = useState<MentionData>(() => {
    if (!classId) return { members: [], groups: [], channels: [] };
    const c = cache.get(classId);
    return c ? c.data : { members: [], groups: [], channels: [] };
  });

  useEffect(() => {
    if (!classId) { setData({ members: [], groups: [], channels: [] }); return; }
    const cached = cache.get(classId);
    if (cached && Date.now() - cached.ts < TTL_MS) { setData(cached.data); return; }
    let cancelled = false;
    // 동시 소비자 중복 fetch 방지 — 진행 중 요청이 있으면 공유, 없으면 새로 시작.
    let p = inflight.get(classId);
    if (!p) {
      p = load(classId);
      inflight.set(classId, p);
      void p.finally(() => { if (inflight.get(classId) === p) inflight.delete(classId); });
    }
    void p.then((d) => {
      if (cancelled) return;
      cache.set(classId, { data: d, ts: Date.now() });
      setData(d);
    });
    return () => { cancelled = true; };
  }, [classId]);

  return data;
}
