import { describe, it, expect } from 'vitest';
import { entryRedirectPath } from './_lib';

describe('entryRedirectPath', () => {
  it('채널 id가 있으면 해당 채널 경로', () => {
    expect(entryRedirectPath('cls-1', 'ch-9')).toBe('/c/cls-1/chat/ch-9');
  });
  it('채널 id가 없으면(null/undefined) 클래스 채팅 루트', () => {
    expect(entryRedirectPath('cls-1', null)).toBe('/c/cls-1/chat');
    expect(entryRedirectPath('cls-1')).toBe('/c/cls-1/chat');
  });
});
