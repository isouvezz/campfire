// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { buildFingerprint, normalizeMessage, topStackFrame } from './fingerprint';

describe('normalizeMessage', () => {
  it('숫자를 #로 치환해 변동값 제거', () => {
    expect(normalizeMessage('failed at id 12345')).toBe('failed at id #');
  });
});

describe('topStackFrame', () => {
  it('첫 at 프레임에서 line:col 제거', () => {
    const stack = 'Error: boom\n    at foo (app.js:10:5)\n    at bar (app.js:20:1)';
    expect(topStackFrame(stack)).toBe('at foo (app.js');
  });
  it('스택 없으면 빈 문자열', () => {
    expect(topStackFrame(undefined)).toBe('');
  });
});

describe('buildFingerprint', () => {
  it('동일 입력은 동일 지문', () => {
    const a = buildFingerprint('runtime', 'boom 1', 'Error\n    at foo (a.js:1:1)');
    const b = buildFingerprint('runtime', 'boom 2', 'Error\n    at foo (a.js:9:9)');
    expect(a).toBe(b); // 숫자·line:col 정규화로 동일
  });
  it('다른 source는 다른 지문', () => {
    expect(buildFingerprint('runtime', 'x')).not.toBe(buildFingerprint('promise', 'x'));
  });
});
