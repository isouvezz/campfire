import { isLectureModerator } from '../role-presentation';

/**
 * 라운지 권한도구(메가폰·조감 grid·zoom out·영역 청취·텔레포트) 사용 가능 여부.
 * 라이브 룸 모더레이터(강사·보조강사·매니저) + ADMIN.
 */
export function canUseLoungePowerTools(role: string | null | undefined): boolean {
  if (!role) return false;
  if (role === 'ADMIN') return true;
  return isLectureModerator(role);
}
