import { isManagementRole } from '../role-presentation';

/**
 * 라운지에서 메가폰·조감 grid·zoom out·영역 청취·텔레포트 등
 * 권한자 전용 도구 사용 가능 여부. 클래스 management 권한자 + ADMIN만 허용.
 */
export function canUseLoungePowerTools(role: string | null | undefined): boolean {
  if (!role) return false;
  if (role === 'ADMIN') return true;
  return isManagementRole(role);
}
