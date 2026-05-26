import { isManagementRole } from '@campfire/shared';

export function canEditClassSettings(role: string | undefined, isAdmin: boolean): boolean {
  if (isAdmin) return true;
  return isManagementRole(role);
}

export function canManageMember(
  actorRole: string | undefined,
  targetRole: string | undefined,
  isAdmin: boolean,
): boolean {
  if (isManagementRole(targetRole)) return false;
  if (isAdmin) return true;
  return isManagementRole(actorRole);
}

// [LOUNGE-DISABLED 2026-05-26] 라운지 기능 보류 — 'lounge' 탭 비활성화. 재활성화: 배열 끝에 'lounge' 복원.
export const TAB_IDS = ['general', 'members', 'groups', 'announcements', 'daily-popup', 'auto-messages', 'activity', 'report', 'color'] as const;
export type TabId = typeof TAB_IDS[number];

export const TAB_LABELS: Record<TabId, string> = {
  general: '일반',
  members: '멤버',
  groups: '그룹',
  announcements: '공지 채널',
  'daily-popup': '데일리 팝업',
  'auto-messages': '자동 메시지',
  activity: '수강생 현황',
  report: '활동 리포트',
  color: '클래스 색상',
  // [LOUNGE-DISABLED 2026-05-26] lounge: '라운지',
};
