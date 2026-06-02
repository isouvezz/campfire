import { describe, it, expect } from 'vitest';
import {
  MAX_MESSAGE_LENGTH,
  LONG_MESSAGE_PLACEHOLDER,
  isOverLengthLimit,
  buildTextAttachmentFile,
} from '../long-message';

describe('long-message', () => {
  it('상수 값이 고정되어 있다', () => {
    expect(MAX_MESSAGE_LENGTH).toBe(2000);
    expect(LONG_MESSAGE_PLACEHOLDER).toBe('[긴 메시지 — 첨부 참조]');
  });

  it('2000자 이하는 초과가 아니다', () => {
    expect(isOverLengthLimit('a'.repeat(2000))).toBe(false);
  });

  it('2001자는 초과다', () => {
    expect(isOverLengthLimit('a'.repeat(2001))).toBe(true);
  });

  it('buildTextAttachmentFile은 text/plain message.txt File을 만든다', () => {
    const f = buildTextAttachmentFile('hello');
    expect(f.name).toBe('message.txt');
    expect(f.type).toBe('text/plain');
    expect(f.size).toBe(5);
  });
});
