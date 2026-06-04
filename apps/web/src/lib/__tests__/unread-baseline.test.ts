import { describe, it, expect } from 'vitest';
import { resolveUnreadSince } from '../unread-baseline';

const A = new Date('2026-01-01T00:00:00Z'); // lastReadAt
const B = new Date('2026-02-01T00:00:00Z'); // channelMemberCreatedAt
const C = new Date('2026-03-01T00:00:00Z'); // enrolledAt

describe('resolveUnreadSince', () => {
  it('lastReadAt이 있으면 항상 그것(다른 값 무시)', () => {
    expect(resolveUnreadSince({ lastReadAt: A, channelMemberCreatedAt: B, enrolledAt: C })).toBe(A);
  });
  it('lastReadAt 없고 channelMemberCreatedAt 있으면 그것', () => {
    expect(resolveUnreadSince({ channelMemberCreatedAt: B, enrolledAt: C })).toBe(B);
  });
  it('lastReadAt·channelMember 없고 enrolledAt 있으면 enrolledAt', () => {
    expect(resolveUnreadSince({ enrolledAt: C })).toBe(C);
  });
  it('전부 없으면 null(DM 등 → 전체 카운트)', () => {
    expect(resolveUnreadSince({})).toBeNull();
  });
  it('null/undefined 혼재도 안전하게 다음 우선순위로', () => {
    expect(resolveUnreadSince({ lastReadAt: null, channelMemberCreatedAt: undefined, enrolledAt: C })).toBe(C);
    expect(resolveUnreadSince({ lastReadAt: null, channelMemberCreatedAt: null, enrolledAt: null })).toBeNull();
  });
});
