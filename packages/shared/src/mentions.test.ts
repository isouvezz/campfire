import { describe, it, expect } from 'vitest';
import { parseContentMentions } from './mentions';

describe('parseContentMentions — @all', () => {
  it('공백/끝 경계의 @all을 인식한다', () => {
    expect(parseContentMentions('@all').mentionsEveryone).toBe(true);
    expect(parseContentMentions('여러분 @all 확인').mentionsEveryone).toBe(true);
  });

  it('@all 뒤 구두점(@all!, @all,)도 인식한다', () => {
    expect(parseContentMentions('@all!').mentionsEveryone).toBe(true);
    expect(parseContentMentions('공지 @all, 확인').mentionsEveryone).toBe(true);
    expect(parseContentMentions('@all.').mentionsEveryone).toBe(true);
  });

  it('단어 일부인 @all은 오탐하지 않는다', () => {
    expect(parseContentMentions('me@all.com').mentionsEveryone).toBe(false);
    expect(parseContentMentions('@allteam').mentionsEveryone).toBe(false);
  });

  it('id 임베드 형식 [@all](mention:all)도 인식한다 (TASK-6141 직렬화 회귀 방어)', () => {
    expect(parseContentMentions('[@all](mention:all) 주목!').mentionsEveryone).toBe(true);
    expect(parseContentMentions('## [@all](mention:all) 공지').mentionsEveryone).toBe(true);
    expect(parseContentMentions('안녕 [@all](mention:all)').mentionsEveryone).toBe(true);
  });
});

describe('parseContentMentions — 그룹 슬러그', () => {
  it('@@slug를 파싱하고 중복 제거한다', () => {
    expect(parseContentMentions('@@team-a hi @@team-a').groupSlugs).toEqual(['team-a']);
  });

  it('멘션 없으면 빈 배열', () => {
    expect(parseContentMentions('일반 메시지').groupSlugs).toEqual([]);
  });
});

describe('parseContentMentions — 그룹 id 임베드', () => {
  it('[@@이름](group:id)에서 groupIds를 추출한다', () => {
    const r = parseContentMentions('[@@1조](group:abc-123) 안녕');
    expect(r.groupIds).toEqual(['abc-123']);
  });

  it('중복 제거 + 순서 보존', () => {
    const r = parseContentMentions('[@@A](group:g1) [@@B](group:g2) [@@A](group:g1)');
    expect(r.groupIds).toEqual(['g1', 'g2']);
  });

  it('레거시 @@slug와 신규 id 임베드 공존', () => {
    const r = parseContentMentions('@@team-a [@@1조](group:g-1)');
    expect(r.groupSlugs).toEqual(['team-a']);
    expect(r.groupIds).toEqual(['g-1']);
  });

  it('임베드 없으면 groupIds 빈 배열', () => {
    expect(parseContentMentions('@@slug 일반').groupIds).toEqual([]);
  });

  it('평문 (group:id) 리터럴은 무시 — 임베드 대괄호 필요', () => {
    expect(parseContentMentions('수상한 (group:victim) 텍스트').groupIds).toEqual([]);
    expect(parseContentMentions('진짜 [@@a](group:g1) 와 가짜 (group:g2)').groupIds).toEqual(['g1']);
  });
});
