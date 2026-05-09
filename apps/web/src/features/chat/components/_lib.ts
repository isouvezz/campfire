// Pure helpers for chat components — MessageList rendering (time/role/grouping)
// + ChatInput input post-processing (emoji shortcodes, file-size labels).
//
// Why MessageList helpers live here: 메시지 리스트는 race-prone optimistic 메시지가 섞이고
// (`temp-` 접두 + 빈 userId) "5분 그룹핑" 윈도우가 발신자 헤더 flicker 차단의 핵심이라 —
// 인라인이면 회귀가 잡히지 않는다.
//
// Why ChatInput helpers live here: 같은 디렉터리의 다른 컴포넌트가 사용할 수 있는
// 순수 함수만 추출. UI/state 로직은 그대로 컴포넌트 안에 둔다.

import type { ClassRole, MessageDto } from '@campfire/shared';

/** 메시지 그룹핑 최대 시간차 (5분). 같은 발신자 + 5분 이내면 헤더 1번만 표시. */
export const GROUP_WINDOW_MS = 5 * 60 * 1000;

/** "오후 1:52" — 시·분 정렬. 메시지 타임스탬프 + 24h-초과 상대시간 폴백. */
export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
}

/** "2026년 5월 9일 오후 1:52:33" — 호버 title용 풀 datetime. */
export function formatFullDateTime(iso: string): string {
  return new Date(iso).toLocaleString('ko-KR', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

/** "01:52" — 호버 시 아바타 너비 안에 정렬되도록 시·분 모두 2자리 (24-hour). */
export function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "2026년 5월 9일" — 날짜 구분선 + relative-time 비교용 키. */
export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
}

/**
 * 상대 시간 — "방금" (<60s), "N분 전" (<60m), "N시간 전" (<24h), 24h 이상이면 절대 시각.
 * @param now epoch ms — 테스트에서 결정성 확보용. 미지정 시 Date.now().
 */
export function formatRelativeTime(iso: string, now: number = Date.now()): string {
  const diff = now - new Date(iso).getTime();
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return '방금';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}분 전`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}시간 전`;
  return formatTime(iso);
}

/** 발신자 이름 텍스트 컬러 — STUDENT는 zinc(중립), 그 외 역할별 액센트. */
export const ROLE_COLORS: Record<ClassRole, string> = {
  INSTRUCTOR: 'text-yellow-400',
  ASSISTANT: 'text-cyan-400',
  MANAGER: 'text-blue-400',
  MENTOR: 'text-green-400',
  STUDENT: 'text-zinc-200',
};

/** 발신자 옆 역할 뱃지 (배경+텍스트 disjoint) — STUDENT는 표시 안 함이 호출 측 정책이지만 키는 유지. */
export const ROLE_BADGE_COLORS: Record<ClassRole, string> = {
  INSTRUCTOR: 'bg-yellow-500/20 text-yellow-400',
  ASSISTANT: 'bg-cyan-500/20 text-cyan-400',
  MANAGER: 'bg-blue-500/20 text-blue-400',
  MENTOR: 'bg-green-500/20 text-green-400',
  STUDENT: 'bg-zinc-700/40 text-zinc-300',
};

const DEFAULT_ROLE_COLOR = 'text-white';

/**
 * 역할 → 이름 텍스트 컬러. 알 수 없는 역할(빈 문자열/타 시스템 enum)은 흰색 — STUDENT의 zinc-200과
 * 구분되는 fallback이라 "역할 매핑 누락"이 시각적으로 드러나도록 유지.
 */
export function getRoleColorClass(role?: string | null): string {
  if (!role) return DEFAULT_ROLE_COLOR;
  return ROLE_COLORS[role as ClassRole] ?? DEFAULT_ROLE_COLOR;
}

/** 역할 → 뱃지 클래스. fallback은 STUDENT 톤(중립 zinc) — 뱃지 자리는 비워도 레이아웃 안깨짐. */
export function getRoleBadgeClass(role?: string | null): string {
  if (!role) return ROLE_BADGE_COLORS.STUDENT;
  return ROLE_BADGE_COLORS[role as ClassRole] ?? ROLE_BADGE_COLORS.STUDENT;
}

/**
 * 두 메시지가 같은 발신자 그룹인지 — 같은 userId + 5분 윈도우 안.
 *
 * Optimistic 메시지의 userId가 race로 비어있을 수 있음 — 그 경우 직전과 같은 group으로 가정해서
 * ack 전에 잠깐 잘못된 발신자 헤더(아바타/이름)가 표시됐다 사라지는 flicker를 차단한다.
 * ack 후 userId가 정확해지면 다시 정확한 group으로 재계산된다.
 */
export function isSameGroup(
  prev: MessageDto | undefined,
  curr: MessageDto,
  groupWindowMs: number = GROUP_WINDOW_MS,
): boolean {
  if (!prev) return false;
  if (curr.id.startsWith('temp-') && !curr.userId) return true;
  if (prev.userId !== curr.userId) return false;
  const diff = new Date(curr.createdAt).getTime() - new Date(prev.createdAt).getTime();
  return Math.abs(diff) < groupWindowMs;
}

/** 직전 메시지와 날짜 키(YYYY년 M월 D일)가 다르면 날짜 구분선 표시. prev 없으면 항상 true (첫 메시지). */
export function needsDateSeparator(prev: MessageDto | undefined, curr: MessageDto): boolean {
  if (!prev) return true;
  return formatDate(prev.createdAt) !== formatDate(curr.createdAt);
}

// ──────────────────────────────────────────────────────────────────────────────
// ChatInput helpers
// ──────────────────────────────────────────────────────────────────────────────

/**
 * 텍스트 이모지 숏코드 매핑 — 전송 직전에 `replaceEmojiShortcodes`로 일괄 치환된다.
 * 실제 emoji-mart picker는 native 이모지를 직접 삽입하므로 이 맵은 키보드 단독 사용자가
 * `:thumbsup:` 같은 코드를 타이핑했을 때만 의미가 있다.
 */
export const EMOJI_SHORTCODES: Record<string, string> = {
  ':thumbsup:': '👍', ':thumbsdown:': '👎', ':heart:': '❤️', ':fire:': '🔥',
  ':smile:': '😄', ':laugh:': '😂', ':cry:': '😢', ':angry:': '😡',
  ':think:': '🤔', ':clap:': '👏', ':wave:': '👋', ':pray:': '🙏',
  ':rocket:': '🚀', ':star:': '⭐', ':check:': '✅', ':x:': '❌',
  ':warning:': '⚠️', ':bulb:': '💡', ':eyes:': '👀', ':100:': '💯',
  ':ok:': '👌', ':party:': '🎉', ':muscle:': '💪', ':coffee:': '☕',
  ':bug:': '🐛', ':sparkles:': '✨', ':boom:': '💥', ':question:': '❓',
};

/**
 * `:word:` 패턴을 EMOJI_SHORTCODES 맵으로 치환. 매칭 안 되는 토큰은 원문 유지(예: `:foo:` →
 * `:foo:`) — 사용자가 일반 콜론을 텍스트로 쓸 때 손상되지 않게.
 */
export function replaceEmojiShortcodes(text: string): string {
  return text.replace(/:[\w]+:/g, (match) => EMOJI_SHORTCODES[match] ?? match);
}

/**
 * 첨부 파일 사이즈 라벨 — UI 표시용 짧은 형식.
 * - `< 1KiB` → "{n}B"
 * - `< 1MiB` → "{n}KB" (소수점 없음)
 * - `>= 1MiB` → "{n.n}MB" (소수점 1자리)
 *
 * SI(1000) 아닌 IEC(1024) 단위. 라벨은 "KB/MB"로 표시하지만 계산은 1024 기준이다.
 */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}
