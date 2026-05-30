import { randomBytes } from 'crypto';

/** 추측 불가한 불투명 초대 토큰(base64url, 32바이트). */
export function generateInviteToken(): string {
  return randomBytes(32).toString('base64url');
}

/** 초대가 현재 사용 가능한지 — 미폐기 + 미만료. */
export function isInvitationUsable(
  inv: { revokedAt: Date | null; expiresAt: Date },
  now: Date = new Date(),
): boolean {
  if (inv.revokedAt) return false;
  if (inv.expiresAt.getTime() <= now.getTime()) return false;
  return true;
}
