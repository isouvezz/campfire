import { describe, it, expect } from 'vitest';
import { excludeMutedRecipients } from './mute-filter.js';

describe('excludeMutedRecipients', () => {
  it('음소거 수신자를 제외한다', () => {
    expect(excludeMutedRecipients(['a', 'b', 'c'], new Set(['b']))).toEqual(['a', 'c']);
  });
  it('음소거 없으면 원본 유지(순서 보존)', () => {
    expect(excludeMutedRecipients(['a', 'b'], new Set())).toEqual(['a', 'b']);
  });
  it('전원 음소거면 빈 배열', () => {
    expect(excludeMutedRecipients(['a', 'b'], new Set(['a', 'b']))).toEqual([]);
  });
});
