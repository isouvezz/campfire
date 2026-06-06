// 멘션 자동완성 — 클라이언트 측 즉시 필터/랭킹 (슬랙·디스코드식).
// 서버 왕복 없이 프리로드된 멤버/그룹을 로컬에서 매칭한다.

const CHOSEONG = ['ㄱ','ㄲ','ㄴ','ㄷ','ㄸ','ㄹ','ㅁ','ㅂ','ㅃ','ㅅ','ㅆ','ㅇ','ㅈ','ㅉ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'] as const;

/** 한글 음절을 초성으로 변환(비한글은 그대로). "정민경" → "ㅈㅁㄱ" */
export function toChoseong(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (c >= 0xac00 && c <= 0xd7a3) out += CHOSEONG[Math.floor((c - 0xac00) / 588)];
    else out += ch;
  }
  return out;
}

/** 쿼리가 전부 초성 문자(ㄱ~ㅎ)인지 — 초성 검색 활성 판단. */
const isChoseongQuery = (q: string) => /^[ㄱ-ㅎ]+$/.test(q);

/** 이름/슬러그를 단어 토큰으로 분리 — "00팀_정민경" → ["00팀","정민경"]. */
function tokens(s: string): string[] {
  return s.split(/[\s_·.\-/@]+/).filter(Boolean);
}

/**
 * haystack 후보들에 대한 쿼리 매칭 점수. 높을수록 상위. -1이면 매칭 없음.
 * 랭킹: 완전일치 > prefix > 단어 prefix > 부분일치 > 초성. 빈 쿼리는 전부 동점(1).
 */
export function matchScore(haystacks: Array<string | null | undefined>, rawQuery: string): number {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return 1; // 빈 쿼리 = 전체 노출(이름순 정렬에 맡김)
  const choQ = isChoseongQuery(q);
  let best = -1;
  for (const hRaw of haystacks) {
    if (!hRaw) continue;
    const h = hRaw.toLowerCase();
    if (h === q) best = Math.max(best, 100);
    else if (h.startsWith(q)) best = Math.max(best, 90);
    else if (tokens(h).some((t) => t.startsWith(q))) best = Math.max(best, 80);
    else if (h.includes(q)) best = Math.max(best, 60);
    if (choQ) {
      const cho = toChoseong(hRaw).toLowerCase();
      if (cho.startsWith(q)) best = Math.max(best, 55);
      else if (cho.includes(q)) best = Math.max(best, 45);
    }
  }
  return best;
}

export interface MentionUser { id: string; name: string; role: string; avatarUrl?: string | null; emailPrefix?: string; }
export interface MentionGroup { id: string; name: string; slug: string; memberCount: number; viewerIsMember?: boolean; }

export function filterUsers(users: MentionUser[], query: string): MentionUser[] {
  return users
    .map((u) => ({ u, s: matchScore([u.name, u.emailPrefix], query) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s || a.u.name.localeCompare(b.u.name, 'ko'))
    .map((x) => x.u);
}

export function filterGroups(groups: MentionGroup[], query: string): MentionGroup[] {
  return groups
    .map((g) => ({ g, s: matchScore([g.name, g.slug], query) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s || a.g.name.localeCompare(b.g.name, 'ko'))
    .map((x) => x.g);
}

export interface MentionChannel { id: string; name: string; type?: string; }

export function filterChannels(channels: MentionChannel[], query: string): MentionChannel[] {
  return channels
    .map((c) => ({ c, s: matchScore([c.name], query) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s || a.c.name.localeCompare(b.c.name, 'ko'))
    .map((x) => x.c);
}

/** 이름에서 쿼리와 일치하는 부분을 강조용으로 분할. 부분일치 없으면(초성 등) 통째 반환. */
export function highlightParts(text: string, query: string): Array<{ text: string; match: boolean }> {
  const q = query.trim();
  if (!q) return [{ text, match: false }];
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return [{ text, match: false }];
  return [
    { text: text.slice(0, idx), match: false },
    { text: text.slice(idx, idx + q.length), match: true },
    { text: text.slice(idx + q.length), match: false },
  ].filter((p) => p.text.length > 0);
}
