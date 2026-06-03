// 콜론(:) 이모지 자동완성 — 클라이언트 즉시 필터/랭킹. mention-match와 같은 패턴.
import type { EmojiMartData } from '@emoji-mart/data';
import { matchScore } from './mention-match';

/** @emoji-mart/data에서 평탄화한 표준 이모지 1건. */
export interface StandardEmoji { id: string; name: string; native: string; keywords: string[]; }

/** 클래스 커스텀 이모지(필터 입력용 최소 형태). */
export interface CustomEmojiLite { name: string; imageUrl: string; }

/** 팝업에 노출/삽입되는 후보. */
export interface EmojiCandidate {
  key: string;       // React key + 중복 구분: 'std:smile' | 'custom:foo'
  label: string;     // 리스트 표시명 (표준=id, 커스텀=name)
  insert: string;    // 본문 삽입 문자열 (표준=native 글리프, 커스텀=:name:)
  type: 'standard' | 'custom';
  native?: string;   // 표준 미리보기 글리프
  imageUrl?: string; // 커스텀 미리보기 이미지
}

/** @emoji-mart/data의 emojis 맵 → StandardEmoji[]. native(글리프)가 없는 항목은 제외. */
export function flattenStandardEmojis(data: EmojiMartData): StandardEmoji[] {
  const out: StandardEmoji[] = [];
  for (const e of Object.values(data.emojis)) {
    const native = e.skins?.[0]?.native;
    if (!native) continue;
    out.push({ id: e.id, name: e.name, native, keywords: e.keywords ?? [] });
  }
  return out;
}

/**
 * `:키워드` 쿼리로 표준+커스텀 이모지를 필터/랭킹. 2글자 미만이면 빈 배열(오발동 방지 2차 방어).
 * 표준은 id+keywords, 커스텀은 name으로 matchScore. 점수 내림차순 → label 길이 → 사전순. 상위 limit개.
 */
export function filterEmojis(
  rawQuery: string,
  standard: StandardEmoji[],
  custom: CustomEmojiLite[],
  limit = 20,
): EmojiCandidate[] {
  const q = rawQuery.trim().toLowerCase();
  if (q.length < 2) return [];

  const scored: Array<{ c: EmojiCandidate; s: number }> = [];

  for (const e of standard) {
    const s = matchScore([e.id, ...e.keywords], q);
    if (s >= 0) {
      scored.push({ c: { key: `std:${e.id}`, label: e.id, insert: e.native, type: 'standard', native: e.native }, s });
    }
  }
  for (const e of custom) {
    const s = matchScore([e.name], q);
    if (s >= 0) {
      scored.push({ c: { key: `custom:${e.name}`, label: e.name, insert: `:${e.name}:`, type: 'custom', imageUrl: e.imageUrl }, s });
    }
  }

  scored.sort((a, b) => b.s - a.s || a.c.label.length - b.c.label.length || a.c.label.localeCompare(b.c.label));
  return scored.slice(0, limit).map((x) => x.c);
}
