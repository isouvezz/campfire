import { describe, it, expect } from 'vitest';
import { parseContentMentions, extractUserMentionIds } from '../mentions';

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

describe('extractUserMentionIds', () => {
  it('content의 (mention:id) 임베드에서 유저 id 추출(중복 제거·순서 보존)', () => {
    const c = '안녕 [@홍길동](mention:u-1) 그리고 [@김](mention:u-2) 또 [@중복](mention:u-1)';
    expect(extractUserMentionIds(c)).toEqual(['u-1', 'u-2']);
  });
  it('임베드 없으면 빈 배열', () => {
    expect(extractUserMentionIds('일반 텍스트 @홍길동')).toEqual([]);
  });
  it('채널 임베드(channel:)는 무시', () => {
    expect(extractUserMentionIds('[#공지](channel:ch-1) [@나](mention:u-9)')).toEqual(['u-9']);
  });
  it('평문 (mention:id) 리터럴은 무시 — 임베드 대괄호 필요', () => {
    // 사용자가 본문에 직접 친 `(mention:..)`는 임베드가 아니므로 over-notify 방지.
    expect(extractUserMentionIds('수상한 (mention:victim) 텍스트')).toEqual([]);
    expect(extractUserMentionIds('진짜 [@a](mention:u-1) 와 가짜 (mention:u-2)')).toEqual(['u-1']);
  });
});
