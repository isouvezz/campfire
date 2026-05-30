import { describe, it, expect } from 'vitest';
import { generateInviteToken, isInvitationUsable } from './invite-token';

describe('generateInviteToken', () => {
  it('URL-safe 랜덤 문자열 생성(충분한 길이, 매번 다름)', () => {
    const a = generateInviteToken();
    const b = generateInviteToken();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(32);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});

describe('isInvitationUsable', () => {
  const now = new Date('2026-05-31T00:00:00Z');
  it('미폐기 + 미만료 → true', () => {
    expect(isInvitationUsable({ revokedAt: null, expiresAt: new Date('2026-06-30T00:00:00Z') }, now)).toBe(true);
  });
  it('폐기됨 → false', () => {
    expect(isInvitationUsable({ revokedAt: new Date('2026-05-30T00:00:00Z'), expiresAt: new Date('2026-06-30T00:00:00Z') }, now)).toBe(false);
  });
  it('만료됨 → false', () => {
    expect(isInvitationUsable({ revokedAt: null, expiresAt: new Date('2026-05-30T00:00:00Z') }, now)).toBe(false);
  });
});
