// 통합 멘션 팝업용 플랫 리스트 빌더 — 순수 함수라 단위 테스트 가능.
import type { MentionUser, MentionGroup } from './mention-match';

export type MentionPickItem =
  | { kind: 'user'; id: string; name: string }
  | { kind: 'group'; id: string; slug: string };

/**
 * 통합 멘션 팝업의 플랫 아이템 리스트 생성.
 * 순서: @all(옵션) → 멤버 → 그룹.
 * 키보드 인덱스와 1:1 대응.
 */
export function buildMentionItems(
  showAll: boolean,
  users: MentionUser[],
  groups: MentionGroup[],
): MentionPickItem[] {
  const result: MentionPickItem[] = [];
  if (showAll) {
    result.push({ kind: 'user', id: 'all', name: 'all' });
  }
  for (const u of users) {
    result.push({ kind: 'user', id: u.id, name: u.name });
  }
  for (const g of groups) {
    result.push({ kind: 'group', id: g.id, slug: g.slug });
  }
  return result;
}
