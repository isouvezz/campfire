// 역할 배지 색상 — 전체 앱에서 공유
export const ROLE_BADGE: Record<string, string> = {
  ADMIN: 'bg-red-500/10 text-red-400',
  INSTRUCTOR: 'bg-yellow-500/10 text-yellow-400',
  TA: 'bg-purple-500/10 text-purple-400',
  STUDENT: 'bg-green-500/10 text-green-400',
  BOT: 'bg-blue-500/10 text-blue-400',
  USER: 'bg-zinc-700 text-zinc-400',
};

export const ROLE_LABELS: Record<string, string> = {
  ADMIN: '관리자',
  INSTRUCTOR: '강사',
  TA: 'TA',
  STUDENT: '수강생',
  BOT: '봇',
  USER: '일반',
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
