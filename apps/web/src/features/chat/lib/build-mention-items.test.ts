import { describe, it, expect } from 'vitest';
import { buildMentionItems } from './build-mention-items';
import type { MentionUser, MentionGroup } from './mention-match';

const users: MentionUser[] = [
  { id: 'u1', name: '정민경', role: 'STUDENT' },
  { id: 'u2', name: '안성민', role: 'MANAGER' },
];
const groups: MentionGroup[] = [
  { id: 'g1', name: '운영진', slug: 'staff', memberCount: 3 },
  { id: 'g2', name: '멘토', slug: 'mentor', memberCount: 5 },
];

describe('buildMentionItems', () => {
  it('@all 포함 시 첫 번째 항목이 @all', () => {
    const items = buildMentionItems(true, users, groups);
    expect(items[0]).toEqual({ kind: 'user', id: 'all', name: 'all' });
  });

  it('@all 미포함 시 첫 항목은 첫 번째 유저', () => {
    const items = buildMentionItems(false, users, groups);
    expect(items[0]).toEqual({ kind: 'user', id: 'u1', name: '정민경' });
  });

  it('순서: @all → 멤버 → 그룹', () => {
    const items = buildMentionItems(true, users, groups);
    const kinds = items.map((x) => x.kind);
    // all, user, user, group, group
    expect(kinds).toEqual(['user', 'user', 'user', 'group', 'group']);
    // @all = id:'all'
    expect(items[0]).toMatchObject({ id: 'all' });
    // 두 번째부터 real users
    expect(items[1]).toMatchObject({ kind: 'user', id: 'u1' });
    expect(items[2]).toMatchObject({ kind: 'user', id: 'u2' });
    // 그룹
    expect(items[3]).toMatchObject({ kind: 'group', id: 'g1', slug: 'staff' });
    expect(items[4]).toMatchObject({ kind: 'group', id: 'g2', slug: 'mentor' });
  });

  it('유저만 있을 때 그룹 없음', () => {
    const items = buildMentionItems(false, users, []);
    expect(items.every((x) => x.kind === 'user')).toBe(true);
    expect(items).toHaveLength(2);
  });

  it('그룹만 있을 때 @all 없음', () => {
    const items = buildMentionItems(false, [], groups);
    expect(items.every((x) => x.kind === 'group')).toBe(true);
    expect(items).toHaveLength(2);
  });

  it('빈 리스트 반환 — 모두 없을 때', () => {
    expect(buildMentionItems(false, [], [])).toHaveLength(0);
    expect(buildMentionItems(true, [], [])).toHaveLength(1); // @all 만
  });
});
