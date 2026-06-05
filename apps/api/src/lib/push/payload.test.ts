import { describe, it, expect } from 'vitest';
import { buildPushPayload } from './payload';

const base = { userName: '김강사', content: 'hello @정민경 회의 시작합니다', channelId: 'ch1', classId: 'c1', isDirectMessage: false, channelName: '공지' };

describe('buildPushPayload', () => {
  it('멘션: 제목에 보낸이+멘션, 딥링크 data.url 포함', () => {
    const p = buildPushPayload(base);
    expect(p.title).toBe('김강사님이 회원님을 멘션했습니다');
    expect(p.body).toBe('hello @정민경 회의 시작합니다');
    expect(p.data.url).toBe('/c/c1/chat/ch1');
  });
  it('DM: 제목 문구·dm 경로', () => {
    const p = buildPushPayload({ ...base, isDirectMessage: true });
    expect(p.title).toBe('김강사님의 메시지');
    expect(p.data.url).toBe('/c/c1/dm/ch1');
  });
  it('본문 100자 초과 시 절단', () => {
    const long = 'a'.repeat(200);
    expect(buildPushPayload({ ...base, content: long }).body.length).toBe(100);
  });
  it('classId 없으면 전역 dm 경로', () => {
    const p = buildPushPayload({ ...base, isDirectMessage: true, classId: null });
    expect(p.data.url).toBe('/dm/ch1');
  });
  it('전체(ALL) 구독 알림(mentioned:false): 멘션 문구 대신 일반 제목', () => {
    const p = buildPushPayload({ ...base, mentioned: false });
    expect(p.title).toBe('김강사님의 메시지');
    expect(p.data.url).toBe('/c/c1/chat/ch1');
  });
  it('mentioned 미지정이면 기존 멘션 제목(기본 true)', () => {
    expect(buildPushPayload(base).title).toBe('김강사님이 회원님을 멘션했습니다');
  });
  it('멘션 임베드 링크는 평문(@이름)으로 환원해 본문에 넣는다', () => {
    const p = buildPushPayload({ ...base, content: '[@정민경](mention:u-1) 회의 시작' });
    expect(p.body).toBe('@정민경 회의 시작');
  });
});
