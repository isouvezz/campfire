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

export const TAB_IDS = ['general', 'members', 'groups', 'announcements', 'daily-popup', 'auto-messages', 'camera-detection', 'activity', 'report', 'color', 'lounge'] as const;
export type TabId = typeof TAB_IDS[number];

export const TAB_LABELS: Record<TabId, string> = {
  general: '일반',
  members: '멤버',
  groups: '그룹',
  announcements: '공지 채널',
  'daily-popup': '데일리 팝업',
  'auto-messages': '자동 메시지',
  'camera-detection': '카메라 감지',
  activity: '수강생 현황',
  report: '활동 리포트',
  color: '클래스 색상',
  lounge: '라운지',
};
