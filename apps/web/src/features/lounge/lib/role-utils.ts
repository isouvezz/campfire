import { canUseLoungePowerTools } from '@campfire/shared';

/**
 * loungeRole은 토큰 엔드포인트에서 소문자로 내려옴 (e.g. 'instructor').
 * canUseLoungePowerTools는 UPPERCASE를 기대하므로 여기서 toUpperCase() 변환.
 * ADMIN은 대소문자 무관하게 통과됨.
 */
export function isPowerUserLounge(loungeRole: string | null | undefined): boolean {
  if (!loungeRole) return false;
  return canUseLoungePowerTools(loungeRole.toUpperCase());
}
