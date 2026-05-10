// Audit page action metadata + filter query helpers.
// Extracted from page.tsx so action taxonomy (icons/labels/colors) and the
// filter→query string mapping can be unit-tested without rendering the table.

export const ACTION_TYPES = [
  'all',
  'LOGIN', 'ADMIN_LOGIN',
  'user.create', 'user.update', 'user.delete', 'user.bulk_create', 'user.reset_password',
  'user.enrollment.add', 'user.enrollment.remove',
  'CREATE_CLASS', 'class.update', 'class.delete', 'class.clone',
  'class.members.bulk_add',
  'MEMBER_ADD', 'MEMBER_REMOVE', 'MEMBER_ROLE_CHANGE',
  'CHANNEL_CREATE', 'CHANNEL_DELETE',
  'settings.update', 'recording.delete', 'broadcast.send',
  'VIDEO_JOIN', 'VIDEO_LEAVE',
  'VIDEO_TRACK_PUBLISH', 'VIDEO_TRACK_UNPUBLISH',
  'VIDEO_ROOM_STARTED', 'VIDEO_ROOM_FINISHED',
  'VIDEO_EGRESS_STARTED', 'VIDEO_EGRESS_UPDATED', 'VIDEO_EGRESS_ENDED',
  'VIDEO_MUTE_PARTICIPANT', 'VIDEO_DISABLE_CAMERA', 'VIDEO_DISABLE_SCREEN_SHARE',
] as const;

export type ActionType = (typeof ACTION_TYPES)[number];

export const ACTION_ICONS: Record<string, string> = {
  'LOGIN': '🔑', 'LOGOUT': '🚪', 'ADMIN_LOGIN': '🛡️',
  'USER_CREATE': '👤', 'USER_UPDATE': '✏️', 'USER_DELETE': '🗑️',
  'CREATE_CLASS': '📚', 'CLASS_CREATE': '📚', 'CLASS_UPDATE': '📝', 'CLASS_DELETE': '🗑️',
  'MEMBER_ADD': '➕', 'MEMBER_REMOVE': '➖', 'MEMBER_ROLE_CHANGE': '🔄',
  'CHANNEL_CREATE': '💬', 'CHANNEL_DELETE': '🗑️',
  'SETTING_UPDATE': '⚙️', 'RECORDING_START': '🔴', 'RECORDING_STOP': '⏹️',
  'user.create': '👤', 'user.update': '✏️', 'user.delete': '🗑️',
  'user.bulk_create': '👥', 'user.reset_password': '🔐',
  'user.enrollment.add': '➕', 'user.enrollment.remove': '➖',
  'class.update': '📝', 'class.delete': '🗑️', 'class.clone': '📋',
  'class.members.bulk_add': '👥',
  'settings.update': '⚙️', 'recording.delete': '🗑️',
  'broadcast.send': '📢',
  'VIDEO_JOIN': '🎥', 'VIDEO_LEAVE': '🚪',
  'VIDEO_TRACK_PUBLISH': '📡', 'VIDEO_TRACK_UNPUBLISH': '🔕',
  'VIDEO_ROOM_STARTED': '🟢', 'VIDEO_ROOM_FINISHED': '⚫',
  'VIDEO_EGRESS_STARTED': '🔴', 'VIDEO_EGRESS_UPDATED': '🟡', 'VIDEO_EGRESS_ENDED': '⏹️',
  'VIDEO_MUTE_PARTICIPANT': '🔇', 'VIDEO_DISABLE_CAMERA': '📷', 'VIDEO_DISABLE_SCREEN_SHARE': '🖥️',
};

export const ACTION_LABELS: Record<string, string> = {
  'LOGIN': '로그인', 'LOGOUT': '로그아웃', 'ADMIN_LOGIN': '관리자 로그인',
  'USER_CREATE': '유저 생성', 'USER_UPDATE': '유저 수정', 'USER_DELETE': '유저 삭제',
  'CREATE_CLASS': '클래스 생성', 'CLASS_CREATE': '클래스 생성', 'CLASS_UPDATE': '클래스 수정', 'CLASS_DELETE': '클래스 삭제',
  'MEMBER_ADD': '멤버 추가', 'MEMBER_REMOVE': '멤버 제거', 'MEMBER_ROLE_CHANGE': '역할 변경',
  'CHANNEL_CREATE': '채널 생성', 'CHANNEL_DELETE': '채널 삭제',
  'SETTING_UPDATE': '설정 변경', 'RECORDING_START': '녹화 시작', 'RECORDING_STOP': '녹화 중지',
  'user.create': '유저 생성', 'user.update': '유저 수정', 'user.delete': '유저 삭제',
  'user.bulk_create': '유저 일괄 생성', 'user.reset_password': '비밀번호 초기화',
  'user.enrollment.add': '클래스 등록', 'user.enrollment.remove': '클래스 해제',
  'class.update': '클래스 수정', 'class.delete': '클래스 삭제', 'class.clone': '클래스 복제',
  'class.members.bulk_add': '멤버 일괄 추가',
  'settings.update': '설정 변경', 'recording.delete': '녹화 삭제',
  'broadcast.send': '일괄 공지',
  'VIDEO_JOIN': '화상 입장', 'VIDEO_LEAVE': '화상 퇴장',
  'VIDEO_TRACK_PUBLISH': '트랙 게시', 'VIDEO_TRACK_UNPUBLISH': '트랙 중단',
  'VIDEO_ROOM_STARTED': '룸 시작', 'VIDEO_ROOM_FINISHED': '룸 종료',
  'VIDEO_EGRESS_STARTED': '녹화 시작', 'VIDEO_EGRESS_UPDATED': '녹화 상태 변경', 'VIDEO_EGRESS_ENDED': '녹화 종료',
  'VIDEO_MUTE_PARTICIPANT': '마이크 끔(강제)', 'VIDEO_DISABLE_CAMERA': '카메라 끔(강제)', 'VIDEO_DISABLE_SCREEN_SHARE': '화면공유 끔(강제)',
};

export interface ActionColor {
  bg: string;
  text: string;
}

// Color rules are evaluated in order. Earlier matches win, so destructive
// actions (delete/remove) take precedence over update/login keywords that
// might also appear in the same string (e.g. "user.delete" hitting both).
export function getActionColor(action: string): ActionColor {
  const a = action.toLowerCase();
  if (a.includes('create') || a.includes('add') || a.includes('bulk')) {
    return { bg: 'bg-green-500/10 border-green-500/20', text: 'text-green-400' };
  }
  if (a.includes('delete') || a.includes('remove')) {
    return { bg: 'bg-red-500/10 border-red-500/20', text: 'text-red-400' };
  }
  if (a.includes('update') || a.includes('change') || a.includes('reset')) {
    return { bg: 'bg-blue-500/10 border-blue-500/20', text: 'text-blue-400' };
  }
  if (a.includes('login') || a.includes('logout')) {
    return { bg: 'bg-zinc-500/10 border-zinc-500/20', text: 'text-zinc-400' };
  }
  if (a.includes('broadcast') || a.includes('send')) {
    return { bg: 'bg-orange-500/10 border-orange-500/20', text: 'text-orange-400' };
  }
  return { bg: 'bg-zinc-500/10 border-zinc-500/20', text: 'text-zinc-400' };
}

export interface AuditFilterState {
  actionFilter: string;
  userSearch: string;
  dateFrom: string;
  dateTo: string;
}

// Build the audit query string. 'all' is treated as no filter (omitted),
// empty user search and empty date strings are also dropped so the URL stays
// minimal — keeps server-side filtering branches simple.
export function buildAuditQueryString(state: AuditFilterState): string {
  const params = new URLSearchParams();
  if (state.actionFilter && state.actionFilter !== 'all') params.set('action', state.actionFilter);
  if (state.userSearch) params.set('user', state.userSearch);
  if (state.dateFrom) params.set('from', state.dateFrom);
  if (state.dateTo) params.set('to', state.dateTo);
  return params.toString();
}

export function getActionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

export function getActionIcon(action: string): string {
  return ACTION_ICONS[action] ?? '🔹';
}
