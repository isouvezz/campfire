import { describe, it, expect } from 'vitest';
import { toChoseong, matchScore, filterUsers, filterGroups, filterChannels, highlightParts, type MentionUser, type MentionChannel } from './mention-match';

describe('toChoseong', () => {
  it('한글 음절을 초성으로', () => {
    expect(toChoseong('정민경')).toBe('ㅈㅁㄱ');
    expect(toChoseong('안성민')).toBe('ㅇㅅㅁ');
  });
  it('비한글은 그대로', () => {
    expect(toChoseong('abc 정민')).toBe('abc ㅈㅁ');
  });
});

describe('matchScore 랭킹', () => {
  it('완전일치 > prefix > 단어prefix > 부분일치', () => {
    expect(matchScore(['정민경'], '정민경')).toBe(100);
    expect(matchScore(['정민경'], '정민')).toBe(90);
    expect(matchScore(['00팀_정민경'], '정민')).toBe(80); // 단어 토큰 prefix
    expect(matchScore(['00팀_정민경'], '민경')).toBe(60); // 부분일치
  });
  it('빈 쿼리는 전부 매칭(1)', () => {
    expect(matchScore(['아무개'], '')).toBe(1);
    expect(matchScore(['아무개'], '   ')).toBe(1);
  });
  it('매칭 없으면 -1', () => {
    expect(matchScore(['정민경'], 'xyz')).toBe(-1);
  });
  it('초성 검색', () => {
    expect(matchScore(['정민경'], 'ㅈㅁㄱ')).toBe(55); // 초성 prefix
    expect(matchScore(['00팀_정민경'], 'ㅈㅁㄱ')).toBeGreaterThan(0); // 초성 부분
  });
  it('이메일prefix(haystack 2번째)도 매칭', () => {
    expect(matchScore(['홍길동', 'gildong'], 'gild')).toBe(90);
  });
});

const users: MentionUser[] = [
  { id: '1', name: '00팀_정민경', role: 'MANAGER' },
  { id: '2', name: '정대리', role: 'STUDENT' },
  { id: '3', name: '안성민', role: 'MANAGER' },
  { id: '4', name: '홍길동', role: 'STUDENT', emailPrefix: 'gildong' },
];

describe('filterUsers', () => {
  it('부분일치 "민경" → 정민경', () => {
    expect(filterUsers(users, '민경').map((u) => u.id)).toEqual(['1']);
  });
  it('초성 "ㅈ" → 정씨들', () => {
    const ids = filterUsers(users, 'ㅈ').map((u) => u.id);
    expect(ids).toContain('1');
    expect(ids).toContain('2');
    expect(ids).not.toContain('3');
  });
  it('빈 쿼리 → 전체(이름순)', () => {
    expect(filterUsers(users, '')).toHaveLength(4);
  });
  it('이메일 prefix로도 검색', () => {
    expect(filterUsers(users, 'gild').map((u) => u.id)).toEqual(['4']);
  });
  it('prefix가 부분일치보다 상위 랭크', () => {
    // '정' → '정대리'(prefix 90) vs '00팀_정민경'(단어prefix 80) → 정대리 먼저
    expect(filterUsers(users, '정').map((u) => u.id)).toEqual(['2', '1']);
  });
});

describe('filterGroups', () => {
  const groups = [
    { id: 'g1', name: '멋사 운영진', slug: 'staff', memberCount: 3 },
    { id: 'g2', name: '멘토', slug: 'mentor', memberCount: 5 },
  ];
  it('slug로 검색', () => {
    expect(filterGroups(groups, 'men').map((g) => g.id)).toEqual(['g2']);
  });
  it('이름 부분일치', () => {
    expect(filterGroups(groups, '운영').map((g) => g.id)).toEqual(['g1']);
  });
});

describe('filterChannels', () => {
  const channels: MentionChannel[] = [
    { id: 'c1', name: '공지사항', type: 'ANNOUNCEMENT' },
    { id: 'c2', name: '문의게시판', type: 'TEXT' },
    { id: 'c3', name: '자유게시판', type: 'TEXT' },
  ];
  it('부분일치 "게시판" → 2건', () => {
    expect(filterChannels(channels, '게시판').map((c) => c.id)).toEqual(['c2', 'c3']);
  });
  it('초성 "ㄱㅈ" → 공지사항', () => {
    expect(filterChannels(channels, 'ㄱㅈ').map((c) => c.id)).toContain('c1');
  });
  it('빈 쿼리 → 전체(이름순)', () => {
    expect(filterChannels(channels, '')).toHaveLength(3);
  });
});

describe('highlightParts', () => {
  it('부분일치 분할', () => {
    expect(highlightParts('00팀_정민경', '정민')).toEqual([
      { text: '00팀_', match: false },
      { text: '정민', match: true },
      { text: '경', match: false },
    ]);
  });
  it('일치 없으면 통째', () => {
    expect(highlightParts('정민경', 'ㅈㅁㄱ')).toEqual([{ text: '정민경', match: false }]);
  });
});
