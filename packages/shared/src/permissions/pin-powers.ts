import { isManagementRole } from '../role-presentation';

/**
 * 비DM 채널의 핀 고정·해제 권한. 글로벌 ADMIN 또는 클래스 management 역할만 허용.
 * DM 채널은 이 함수를 거치지 않고 참가자 여부(isDmParticipant)로 판정한다.
 */
export function canManagePins(role: string | null | undefined, globalRole?: string | null): boolean {
  if (globalRole === 'ADMIN') return true;
  return isManagementRole(role);
}
