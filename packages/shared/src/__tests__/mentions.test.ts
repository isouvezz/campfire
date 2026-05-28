import { describe, it, expect } from 'vitest';
import { parseContentMentions } from '../mentions';

describe('parseContentMentions', () => {
  it('@@slug 그룹 추출 (소문자 정규화·중복 제거)', () => {
    expect(parseContentMentions('안녕 @@team-leads 그리고 @@TEAM-LEADS').groupSlugs).toEqual(['team-leads']);
  });

  it('여러 그룹 슬러그', () => {
    expect(parseContentMentions('@@a @@bee-3 끝').groupSlugs).toEqual(['a', 'bee-3']);
  });

  it('그룹 없으면 빈 배열', () => {
    expect(parseContentMentions('일반 메시지 @사용자').groupSlugs).toEqual([]);
  });

  it('@all 감지 (경계 구분)', () => {
    expect(parseContentMentions('@all 모두 보세요').mentionsEveryone).toBe(true);
    expect(parseContentMentions('끝에 @all').mentionsEveryone).toBe(true);
    expect(parseContentMentions('중간 @all 단어').mentionsEveryone).toBe(true);
  });

  it('@all 오탐 방지 (이메일·접두)', () => {
    expect(parseContentMentions('me@all.com 입니다').mentionsEveryone).toBe(false);
    expect(parseContentMentions('@allies 화이팅').mentionsEveryone).toBe(false);
  });

  it('그룹+전체 동시', () => {
    const r = parseContentMentions('@@dev @all 공지');
    expect(r.groupSlugs).toEqual(['dev']);
    expect(r.mentionsEveryone).toBe(true);
  });
});
