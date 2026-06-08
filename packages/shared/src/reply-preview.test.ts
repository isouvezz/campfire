import { describe, it, expect } from 'vitest';
import { buildReplyPreview } from './reply-preview';

describe('buildReplyPreview', () => {
  it('멘션 임베드를 평문으로 환원', () => {
    expect(buildReplyPreview('[@철수](mention:u1) 안녕')).toBe('@철수 안녕');
  });
  it('줄바꿈/연속공백을 단일 공백으로', () => {
    expect(buildReplyPreview('a\n\nb   c')).toBe('a b c');
  });
  it('120자 초과는 잘리고 … 붙음 (총 121자)', () => {
    const out = buildReplyPreview('x'.repeat(200));
    expect(out.endsWith('…')).toBe(true);
    expect(out.length).toBe(121);
  });
  it('빈 본문은 빈 문자열', () => {
    expect(buildReplyPreview('')).toBe('');
  });
});
