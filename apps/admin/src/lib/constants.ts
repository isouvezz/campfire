// Role 단일 source — packages/shared/src/role-presentation.ts re-export
import {
  ROLE_LABELS as CLASS_ROLE_LABELS,
  ROLE_ORDER,
  MANAGEMENT_ROLES,
  isManagementRole,
} from '@campfire/shared';

export { ROLE_ORDER, MANAGEMENT_ROLES, isManagementRole };

// 클래스 내 역할 5종 (admin 셀렉트박스·필터·통계용)
export const CLASS_ROLES = ['INSTRUCTOR', 'ASSISTANT', 'MANAGER', 'MENTOR', 'STUDENT'] as const;

// 글로벌 역할 + 클래스 역할 라벨 통합 (admin UI용)
// shared의 5종 ClassRole 라벨 + admin 고유 globalRole 라벨(ADMIN/USER/BOT) 합집합
export const ROLE_LABELS: Record<string, string> = {
  ...CLASS_ROLE_LABELS,
  ADMIN: '관리자',
  BOT: '봇',
  USER: '일반',
};

// 역할 배지 색상 — globalRole + 5개 클래스 역할
export const ROLE_BADGE: Record<string, string> = {
  ADMIN: 'bg-red-500/10 text-red-400',
  INSTRUCTOR: 'bg-yellow-500/10 text-yellow-400',
  ASSISTANT: 'bg-cyan-500/10 text-cyan-400',
  MANAGER: 'bg-blue-500/10 text-blue-400',
  MENTOR: 'bg-green-500/10 text-green-400',
  STUDENT: 'bg-zinc-500/10 text-zinc-400',
  BOT: 'bg-blue-500/10 text-blue-400',
  USER: 'bg-zinc-700 text-zinc-400',
};

// 한국어 날짜 포맷 (4월 27일 오전 9:25)
export function formatDateKR(dateStr: string): string {
  const d = new Date(dateStr);
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const hours = d.getHours();
  const minutes = d.getMinutes().toString().padStart(2, '0');
  const ampm = hours < 12 ? '오전' : '오후';
  const displayHour = hours % 12 || 12;
  return `${month}월 ${day}일 ${ampm} ${displayHour}:${minutes}`;
}
