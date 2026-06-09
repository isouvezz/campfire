// Pure helpers for chat components — MessageList rendering (time/role/grouping
// + scroll thresholds + 메시지 permalink + edit-last lookup) + ChatInput input
// post-processing (emoji shortcodes, file-size labels).
//
// Why MessageList helpers live here: 메시지 리스트는 race-prone optimistic 메시지가 섞이고
// (`temp-` 접두 + 빈 userId) "5분 그룹핑" 윈도우가 발신자 헤더 flicker 차단의 핵심이라 —
// 인라인이면 회귀가 잡히지 않는다.
//
// Why ChatInput helpers live here: 같은 디렉터리의 다른 컴포넌트가 사용할 수 있는
// 순수 함수만 추출. UI/state 로직은 그대로 컴포넌트 안에 둔다.

import type { ClassRole, MessageDto } from '@campfire/shared';
import { parseContentMentions, extractUserMentionIds } from '@campfire/shared';
import { ROLE_LABELS, isManagementRole } from '@campfire/shared';
import { isStableMessageId } from '../hooks/_lib';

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

/**
 * 활동 목록(내 활동) 타임스탬프 — 24시간 내는 상대시간("n시간 전"),
 * 그 이상은 날짜로 표시(올해: "6월 7일", 다른 해: "2025. 12. 1.").
 * formatRelativeTime은 24h 초과 시 시각만("오후 02:53") 보여줘 언제인지 알 수 없으므로 목록 전용으로 분리.
 */
export function formatActivityTime(iso: string, now: number = Date.now()): string {
  const then = new Date(iso);
  if (now - then.getTime() < 24 * 60 * 60 * 1000) return formatRelativeTime(iso, now);
  const sameYear = then.getFullYear() === new Date(now).getFullYear();
  return then.toLocaleDateString(
    'ko-KR',
    sameYear ? { month: 'long', day: 'numeric' } : { year: 'numeric', month: 'numeric', day: 'numeric' },
  );
}

/** 발신자 이름 텍스트 컬러 — STUDENT는 zinc(중립), 그 외 역할별 액센트. */
export const ROLE_COLORS: Record<ClassRole, string> = {
  INSTRUCTOR: 'text-yellow-700 dark:text-yellow-400',
  ASSISTANT: 'text-cyan-700 dark:text-cyan-400',
  MANAGER: 'text-blue-700 dark:text-blue-400',
  MENTOR: 'text-green-700 dark:text-green-400',
  STUDENT: 'text-foreground-strong dark:text-foreground-bright',
};

/** 발신자 옆 역할 뱃지 (배경+텍스트 disjoint) — STUDENT는 표시 안 함이 호출 측 정책이지만 키는 유지. */
export const ROLE_BADGE_COLORS: Record<ClassRole, string> = {
  INSTRUCTOR: 'bg-yellow-500/20 text-yellow-700 dark:text-yellow-400',
  ASSISTANT: 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-400',
  MANAGER: 'bg-blue-500/20 text-blue-700 dark:text-blue-400',
  MENTOR: 'bg-green-500/20 text-green-700 dark:text-green-400',
  STUDENT: 'bg-control/40 text-hover-foreground',
};

const DEFAULT_ROLE_COLOR = 'text-foreground-strong';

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
 * customNames에 포함된 이름은 커스텀 이모지이므로 치환하지 않는다(커스텀이 빌트인 숏코드보다 우선).
 */
export function replaceEmojiShortcodes(text: string, customNames?: ReadonlySet<string>): string {
  // 코드 펜스(```...```)·인라인 코드(`...`)는 리터럴 보존 — 코드 안 `:bug:` 같은 토큰이
  // 이모지로 잘못 치환되지 않도록 코드 외 영역만 치환.
  const sub = (s: string) => s.replace(/:(\w+):/g, (m, name: string) => {
    if (customNames?.has(name)) return m; // 커스텀 이모지 이름은 보존(:name: → 렌더 시 이미지)
    return EMOJI_SHORTCODES[m] ?? m;
  });
  const codeSegment = /```[\s\S]*?```|`[^`\n]+`/g;
  let result = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = codeSegment.exec(text)) !== null) {
    result += sub(text.slice(lastIndex, match.index)); // 코드 앞 일반 텍스트만 치환
    result += match[0];                                 // 코드 세그먼트는 그대로
    lastIndex = match.index + match[0].length;
  }
  result += sub(text.slice(lastIndex));
  return result;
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

/**
 * TipTap 에디터 JSON에서 사용자 멘션(`@`, node type `mention`)의 userId(`attrs.id`)를 수집.
 *
 * 직렬화 마크다운은 `@이름`(label)만 남기므로 — 알림·카운트의 **권위 있는 멘션 신호는 id**로
 * 별도 전달한다(`mentionedUserIds`). 그룹 멘션(`groupMention`)은 본문 `group:id` 임베드(+레거시 `@@slug`)로 서버가 파싱하므로 여기서 제외.
 * 중복 제거 + 순서 보존, 문자열이 아닌 id는 무시.
 */
export function collectMentionUserIds(doc: EditorNode | null | undefined): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  function walk(node: EditorNode | undefined): void {
    if (!node) return;
    if (node.type === 'mention') {
      const id = node.attrs?.['id'];
      if (typeof id === 'string' && id.length > 0 && !seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) walk(child);
    }
  }
  walk(doc ?? undefined);
  return ids;
}

interface EditorNode {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: EditorNode[];
}

// ──────────────────────────────────────────────────────────────────────────────
// MessageList scroll/permalink helpers
// ──────────────────────────────────────────────────────────────────────────────

/** 메시지 permalink 쿼리 키 — `?msg=<id>` 형태. 알림 클릭/링크 복사가 같은 키 사용. */
export const MESSAGE_LINK_PARAM = 'msg';

/**
 * 하단 근처 자동 스크롤 임계 (px). 100px 이내면 새 메시지 도착 시 자동으로 따라 내려간다.
 * 이보다 멀면 사용자가 위로 스크롤한 상태로 보고 "N개의 새 메시지" 카운터만 갱신.
 */
export const NEAR_BOTTOM_THRESHOLD_PX = 100;

/**
 * "최하단으로" 버튼 노출 임계 (px). 300px 이상 떨어지면 버튼 표시.
 * NEAR_BOTTOM(100)보다 큰 hysteresis 영역을 둬서 버튼이 깜박이지 않게 한다.
 */
export const SCROLL_BUTTON_THRESHOLD_PX = 300;

/**
 * 무한 스크롤 (위로) trigger 임계 (px). scrollTop이 50px 이내면 이전 메시지 페이지 로드.
 * 너무 작으면 사용자가 살짝만 올려도 트리거되어 멈칫함, 너무 크면 사용자가 위로 도달 전에 페이지가 끝남.
 */
export const LOAD_MORE_TOP_THRESHOLD_PX = 50;

/**
 * 메시지 영구 링크 — `${origin}${pathname}?msg=${id}`. 호출 측은 window.location의 origin/
 * pathname을 그대로 넘기면 된다 (서버 측에서도 string 합성만으로 사용 가능하게 해 SSR-safe).
 */
export function buildMessageLink(origin: string, pathname: string, msgId: string): string {
  return `${origin}${pathname}?${MESSAGE_LINK_PARAM}=${msgId}`;
}

/** 하단 근처 여부 — 새 메시지 자동 스크롤 결정에 사용. */
export function isNearBottom(
  distFromBottom: number,
  threshold: number = NEAR_BOTTOM_THRESHOLD_PX,
): boolean {
  return distFromBottom < threshold;
}

/** "최하단으로" 버튼 표시 여부 — 임계보다 멀면 true. */
export function shouldShowScrollButton(
  distFromBottom: number,
  threshold: number = SCROLL_BUTTON_THRESHOLD_PX,
): boolean {
  return distFromBottom > threshold;
}

/** 위쪽 끝 근처에서 추가 페이지 로드 트리거 여부. */
export function shouldTriggerLoadMore(
  scrollTop: number,
  threshold: number = LOAD_MORE_TOP_THRESHOLD_PX,
): boolean {
  return scrollTop < threshold;
}

/**
 * ↑키로 마지막으로 보낸 내 메시지 수정 — messages는 최신순(messages[0]이 가장 최근).
 * 옵티미스틱(temp-)/실패(failed-) 메시지는 제외 — 서버 ack 끝난 안정 id만 수정 가능.
 *
 * @param messages 최신순 정렬된 메시지 배열 (useMessages.messages)
 * @param currentUserId 현재 로그인 사용자 id — 본인 메시지만 매칭
 * @returns 가장 최근 stable own 메시지 또는 undefined
 */
export function findLastOwnEditableMessage(
  messages: readonly MessageDto[],
  currentUserId: string,
): MessageDto | undefined {
  if (!currentUserId) return undefined;
  return messages.find((m) => m.userId === currentUserId && isStableMessageId(m.id));
}

// ──────────────────────────────────────────────────────────────────────────────
// MessageItem inline helpers (rendering decisions)
// ──────────────────────────────────────────────────────────────────────────────

/** 빈 사용자 이름 표시 시 폴백 — 본인 메시지는 백엔드가 userName을 채우지 않을 수 있어 '나'. */
export const FALLBACK_DISPLAY_NAME = '나';

/**
 * 메시지 발신자 표시 이름 — `userName`이 비어 있으면 '나'.
 * 본인 옵티미스틱 메시지는 ack 전 userName이 비어있을 수 있어 '나' 폴백이 필요하다.
 */
export function getMessageDisplayName(userName: string | null | undefined): string {
  return userName && userName.length > 0 ? userName : FALLBACK_DISPLAY_NAME;
}

/**
 * 수정된 메시지 여부 — 생성/수정 timestamp가 다르면 true.
 * Prisma `updatedAt`은 첫 INSERT에서도 createdAt과 동일 ms로 채워지므로 strict equality로 충분하다.
 */
export function isMessageEdited(
  msg: Pick<MessageDto, 'createdAt' | 'updatedAt'>,
): boolean {
  return msg.updatedAt !== msg.createdAt;
}

/**
 * 메시지 삭제 권한 — 본인이거나 ADMIN이거나 관리 역할(INSTRUCTOR/ASSISTANT/MANAGER).
 *
 * MENTOR/STUDENT는 본인 메시지만 삭제 가능. ADMIN(시스템 전역 관리자)은 클래스 역할에 없는
 * 별도 역할이라 isManagementRole에 잡히지 않으므로 별도 분기 유지.
 */
export function canDeleteMessage(isOwner: boolean, currentUserRole: string): boolean {
  if (isOwner) return true;
  if (currentUserRole === 'ADMIN') return true;
  return isManagementRole(currentUserRole);
}

/**
 * 발신자 옆 역할 뱃지 표시 여부 — STUDENT는 라벨 미표시(다수가 STUDENT라 시각적 노이즈),
 * 알 수 없는 역할(빈/타 시스템 enum)도 미표시.
 */
export function shouldShowRoleBadge(role: string | null | undefined): boolean {
  if (!role) return false;
  if (role === 'STUDENT') return false;
  return role in ROLE_LABELS;
}

/**
 * 메시지 수정 textarea의 줄 수 — 줄 수 + 1, 최대 max(기본 8)로 클램프.
 * 줄 수 + 1: 마지막 줄 끝에 캐럿이 보이도록 한 줄 여유. 빈 문자열도 최소 2줄 보장.
 */
export function getEditTextareaRows(content: string, max: number = 8): number {
  const lineCount = content.split('\n').length;
  return Math.min(lineCount + 1, max);
}

/**
 * 수정 제출 시 보낼 trim된 텍스트 — 제출 안 할 거면 null.
 * - 빈 문자열로 trim되면 null (수정으로 빈 메시지 만들 수 없음)
 * - 원본과 동일하면 null (no-op edit은 서버 호출 안 함)
 *
 * 참고: 빈 메시지로 만들고 싶으면 삭제 버튼을 써야 하며, 본 함수는 의도적으로 reject한다.
 */
export function computeEditedContent(
  currentContent: string,
  originalContent: string,
): string | null {
  const trimmed = currentContent.trim();
  if (!trimmed) return null;
  if (trimmed === originalContent) return null;
  return trimmed;
}

/**
 * "NEW" 라인 표시 여부 — 직전 메시지의 id가 seenBoundary와 일치할 때만.
 * `prevMsgId`가 undefined(첫 메시지)거나 boundary가 null이면 false.
 */
export function shouldShowNewLine(
  prevMsgId: string | undefined,
  newLineAfterMsgId: string | null,
): boolean {
  if (!newLineAfterMsgId) return false;
  if (!prevMsgId) return false;
  return prevMsgId === newLineAfterMsgId;
}

/**
 * 채널 첫 로드 시 "이미 본 메시지" 경계로 쓸 id — sortedAsc(오래된→최신) 마지막 메시지 id.
 *
 * 마지막 메시지가 옵티미스틱(temp-) 상태라면 undefined를 반환 — 옵티미스틱 ack 전엔 boundary
 * 미설정 상태로 둬서, ack 직후 진짜 id로 boundary가 잡히도록 한다.
 */
export function pickInitialSeenBoundaryId(
  sortedAsc: readonly MessageDto[],
): string | undefined {
  const latest = sortedAsc[sortedAsc.length - 1];
  if (!latest) return undefined;
  if (!isStableMessageId(latest.id)) return undefined;
  return latest.id;
}

// ──────────────────────────────────────────────────────────────────────────────
// MessageList timing/layout constants + className composition
// ──────────────────────────────────────────────────────────────────────────────

/** 하이라이트 클래스 유지 시간 — globals.css `.animate-highlight-flash` 애니메이션(2s)과 일치시켜
 *  깜빡임이 도중에 잘리거나(짧으면) 끝난 뒤 잔류(길면)하지 않게 한다. */
export const MESSAGE_HIGHLIGHT_DURATION_MS = 2000;

/**
 * 모바일 메시지 롱프레스로 액션 메뉴를 띄우는 임계 시간 (ms).
 * 너무 짧으면 스크롤 도중 의도치 않게 열리고, 너무 길면 인터랙션이 둔하게 느껴진다.
 */
export const MOBILE_LONG_PRESS_DURATION_MS = 500;

/**
 * 첫 로드 스켈레톤 개수 — 한 화면 분량(아바타+2줄 텍스트) 6개로 시각적 placeholder 확보.
 */
export const INITIAL_SKELETON_COUNT = 6;

/**
 * 답글 N개 라벨 — 스레드 진입 버튼에 표시되는 한국어 카운트.
 * 호출 측은 count > 0일 때만 호출(0개는 버튼 자체를 렌더하지 않음).
 */
export function formatReplyCountLabel(count: number): string {
  return `${count}개의 답글`;
}

/** 스레드 마지막 답글 상대시각 — "방금 전" / "N분 전" / "N시간 전" / 날짜. */
export function formatThreadLastReply(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return '방금 전';
  if (min < 60) return `${min}분 전`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}시간 전`;
  return new Date(iso).toLocaleDateString('ko-KR');
}

/**
 * MessageItem 외곽 컨테이너 className — 5개 boolean state 조합으로 결정.
 *
 * - 항상 적용: `group relative rounded px-2 transition-colors hover:bg-foreground/[0.03]`
 * - isGroupStart: 그룹 시작이면 위 마진 + 약간의 상단 padding(`mt-3 pt-1`),
 *   그룹 내부면 1px(`pt-px`)만 — 동일 발신자 연속 메시지 빈틈 차단
 * - hasAttachments: 첨부 있으면 하단 padding 6px(`pb-1.5`)로 첨부 카드와 hover bg 시각 정렬
 * - isOptimistic: ack 전 메시지는 50% 투명 — 전송 중임을 시각화
 * - isFailed: 좌측 빨간 보더 + 옅은 빨강 배경 — 재시도/삭제 액션 영역 강조
 * - isHighlighted: permalink/알림 진입 시 짧게 깜박이는 애니메이션 (CSS keyframe)
 *
 * Boolean 5개 → 32 조합이 되지만 충돌 없이 직교적이라 단순 결합으로 충분.
 */
export function getMessageItemContainerClassName(opts: {
  isGroupStart: boolean;
  hasAttachments: boolean;
  isOptimistic: boolean;
  isFailed: boolean;
  isHighlighted: boolean;
  /** 본인이 멘션된 메시지 — 디스코드식 좌측 주황 보더 + 옅은 주황 배경 강조. */
  mentionsMe?: boolean;
}): string {
  const parts: string[] = [
    'group relative',
    opts.isGroupStart ? 'mt-3 pt-1' : 'pt-px',
    opts.hasAttachments ? 'pb-1.5' : 'pb-1',
    'px-2 transition-colors hover:bg-foreground/[0.03]',
  ];
  if (opts.isOptimistic) parts.push('opacity-50');
  // 좌측 보더 강조(멘션·실패)가 있을 땐 rounded를 빼서 보더가 모서리와 어긋나지 않게(디스코드식 flush).
  // 일반 메시지는 hover 라운드 유지.
  if (opts.isFailed) parts.push('border-l-2 border-red-500/50 bg-red-50 dark:bg-red-950/10');
  // 본인 멘션 강조 — orange-500 좌측 보더 + 10% 주황 틴트(라이트/다크 모두 자연스러움).
  // 실패(빨강) 상태가 우선이라 else로 둔다.
  else if (opts.mentionsMe) parts.push('border-l-2 border-orange-500 bg-orange-500/10');
  else parts.push('rounded');
  if (opts.isHighlighted) parts.push('animate-highlight-flash');
  return parts.join(' ');
}

/**
 * 메시지 본문이 현재 사용자를 멘션하는지 — 본인 멘션 강조용(클라 도출, 백엔드 불필요).
 * - @all  : parseContentMentions(content).mentionsEveryone
 * - @user : 본문에 `(mention:<userId>)` 토큰(=`[@name](mention:id)` 직렬화) 포함
 * - @@group: 본문의 그룹 멘션이 내가 속한 그룹과 겹침 — 레거시 @@slug(groupSlugs vs myGroupSlugs) +
 *   신규 id 임베드(groupIds vs myGroupIds) 둘 중 하나라도 매칭. myGroupSlugs/myGroupIds는
 *   useMentionData의 groups에서 viewerIsMember인 것들의 slug/id(클래스별 프리로드).
 */
export function contentMentionsCurrentUser(
  content: string,
  currentUserId: string | null | undefined,
  myGroupSlugs: string[] = [],
  myGroupIds: string[] = [],
): boolean {
  if (!currentUserId || !content) return false;
  const parsed = parseContentMentions(content);
  if (parsed.mentionsEveryone) return true;
  // 서버 추출기와 동일하게 `](mention:id)` 형태만 인정(리터럴 텍스트 `(mention:id)` 오탐 방지·뱃지와 정합).
  if (extractUserMentionIds(content).includes(currentUserId)) return true;
  if (myGroupSlugs.length > 0 && parsed.groupSlugs.some((s) => myGroupSlugs.includes(s))) return true;
  if (myGroupIds.length > 0 && parsed.groupIds.some((id) => myGroupIds.includes(id))) return true;
  return false;
}

// ──────────────────────────────────────────────────────────────────────────────
// SearchModal helpers — query/regex/URL 빌더 + 결과 라벨
// ──────────────────────────────────────────────────────────────────────────────

/**
 * 검색 최소 글자 수 — 1글자만으로는 너무 광범위해 의미 없는 결과가 쏟아진다 (ko-KR
 * 형태소 검색 특성상). UI 힌트("최소 2글자 입력")와 동기화 유지.
 */
export const MIN_SEARCH_QUERY_LENGTH = 2;

/**
 * `to` 날짜 inclusive end-of-day suffix — 날짜 입력은 'YYYY-MM-DD'이지만 서버는 ISO 인스턴스로
 * 파싱해 strict-less 비교. T00:00:00이 되면 그날 메시지를 모두 놓치므로 23:59:59.999Z로 보강.
 */
export const SEARCH_TO_END_OF_DAY_SUFFIX = 'T23:59:59.999Z';

/**
 * 정규식 메타문자 escape — 사용자 입력을 RegExp 생성에 안전하게 끼워넣을 때 사용.
 * `.*+?^${}()|[]\\`을 backslash로 막아 검색어 'C++'·'a.b'·'(test)' 같은 특수문자 그대로 매칭.
 */
export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 검색어 → 하이라이트 정규식 — 공백으로 split해 길이 ≥ minLen 토큰만 살린다.
 * - 모든 토큰이 1글자라 살아남는 게 없으면 null (UI는 그냥 plain 렌더)
 * - 토큰들이 escaped된 채 OR(`|`)로 결합 + `gi` flag (대소문자 무시 + global)
 *
 * 1글자 토큰 제외 이유: 'a' 한 글자 매칭은 거의 모든 텍스트에 해당해 mark 폭주.
 *
 * @param minLen 최소 토큰 길이 (기본 2 — MIN_SEARCH_QUERY_LENGTH와 동일).
 */
export function buildSearchHighlightPattern(
  query: string,
  minLen: number = MIN_SEARCH_QUERY_LENGTH,
): RegExp | null {
  const terms = query.split(/\s+/).filter((t) => t.length >= minLen);
  if (terms.length === 0) return null;
  return new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi');
}

/** 검색 결과 1건 — API 응답 `data[]` 형태. SearchModal/SearchResultsView 공용. */
export interface SearchResult {
  id: string;
  channelId: string;
  channelName: string;
  userId: string;
  userName: string;
  userAvatar: string | null;
  channelType: string;
  classId: string;
  content: string;
  createdAt: string;
  /** 스레드 답글이면 부모(루트) 메시지 id. 최상위 메시지면 null. 클릭 시 스레드 패널로 점프. */
  threadId: string | null;
}

/** 검색 결과 화면 페이지당 로드 건수(무한 스크롤). */
export const SEARCH_PAGE_SIZE = 30;

/**
 * 검색 결과 클릭 시 네비게이션 결정 — 스레드 패널을 열지(thread)·본 채팅에서 어느 메시지로 점프할지(target).
 *
 * - 최상위 메시지: 본 채팅에서 그 메시지로 점프.
 * - 스레드 답글(parentMessageId 있음):
 *   - 모바일: 스레드 풀스크린만 열고 답글로 스크롤(본 채팅 점프 없음).
 *   - 데스크톱: 우측 스레드 패널을 열고(답글로 스크롤) **동시에** 본 채팅을 스레드 루트(부모)로 점프·하이라이트.
 *     (스레드가 어느 대화 맥락에 속하는지 본문에서도 보이게 — 슬랙/디스코드식.)
 */
export function resolveSearchResultNavigation(args: {
  channelId: string;
  messageId: string;
  parentMessageId?: string;
  isDesktop: boolean;
}): {
  thread?: { channelId: string; parentMessageId: string; replyId: string };
  target?: { channelId: string; messageId: string };
} {
  const { channelId, messageId, parentMessageId, isDesktop } = args;
  if (parentMessageId) {
    return {
      thread: { channelId, parentMessageId, replyId: messageId },
      ...(isDesktop ? { target: { channelId, messageId: parentMessageId } } : {}),
    };
  }
  return { target: { channelId, messageId } };
}

/** 검색 모달 advanced 필터 — 빈 문자열/false면 query string에서 omit. */
export interface SearchFilters {
  channel: string;
  /** YYYY-MM-DD 형식 — 빈 문자열이면 미적용. */
  from: string;
  /** YYYY-MM-DD 형식 — `${to}T23:59:59.999Z`로 변환되어 inclusive end-of-day. */
  to: string;
  hasAttachments: boolean;
  /** 작성자 userId — 빈 문자열이면 미적용. */
  userId: string;
}

/** 모달 열림 시점/리셋 시점 기본값 — 모든 필터 비활성. */
export const DEFAULT_SEARCH_FILTERS: SearchFilters = {
  channel: '',
  from: '',
  to: '',
  hasAttachments: false,
  userId: '',
};

/**
 * 메시지 스크롤 dedup 키 — 같은 메시지라도 nonce를 바꾸면 재스크롤을 허용한다.
 * (MessageList가 sorted 재계산 시 반복 스크롤하지 않도록 키 동일 시 스킵하는 데 사용)
 */
export function scrollDedupeKey(targetMessageId: string, scrollNonce: number): string {
  return `${targetMessageId}#${scrollNonce}`;
}

/**
 * 스크롤 "도착" 판정 상태 — 점프 시 scrollIntoView(smooth) 후 컨테이너 scrollTop이 정착했는지를
 * rAF로 추적하는 순수 로직. 매 프레임 stepScrollSettle에 (scrollTop, now)을 먹이고 arrived면 하이라이트 트리거.
 */
export interface ScrollSettleState {
  lastTop: number;
  stableFrames: number;
  hasMoved: boolean;
  startMs: number;
}

export interface ScrollSettleOpts {
  /** 안정으로 인정할 연속 프레임 수(기본 3) */
  stableFrames?: number;
  /** 이동이 한 번도 관찰되지 않은 동안엔 이 시간(ms, 기본 120) 경과 전까진 "도착"으로 인정 안 함.
   *  smooth-scroll 시작 지연(초반 몇 프레임 scrollTop 정지)을 도착으로 오판(premature-stable)하는 것 방지. */
  minSettleMs?: number;
  /** 최대 대기(ms, 기본 1500) — 초과 시 강제 도착 */
  timeoutMs?: number;
}

export function initScrollSettle(top: number, nowMs: number): ScrollSettleState {
  return { lastTop: top, stableFrames: 0, hasMoved: false, startMs: nowMs };
}

/**
 * 한 프레임 진행. |delta|>=1px면 "이동 관찰"(stableFrames 리셋, hasMoved=true), 아니면 stableFrames++.
 * arrived: (stableFrames 충족 AND (이동을 봤거나 minSettleMs 경과)) OR timeout 초과.
 * → 스크롤이 아직 안 움직인 초반 정지 구간을 도착으로 오판하지 않음. 이미 가운데(미이동)면 minSettleMs 후 도착.
 */
export function stepScrollSettle(
  s: ScrollSettleState,
  top: number,
  nowMs: number,
  opts: ScrollSettleOpts = {},
): { state: ScrollSettleState; arrived: boolean } {
  const stableNeeded = opts.stableFrames ?? 3;
  const minSettleMs = opts.minSettleMs ?? 120;
  const timeoutMs = opts.timeoutMs ?? 1500;
  const moved = Math.abs(top - s.lastTop) >= 1;
  const next: ScrollSettleState = moved
    ? { ...s, lastTop: top, stableFrames: 0, hasMoved: true }
    : { ...s, stableFrames: s.stableFrames + 1 };
  const elapsed = nowMs - s.startMs;
  const settled = next.stableFrames >= stableNeeded && (next.hasMoved || elapsed >= minSettleMs);
  return { state: next, arrived: settled || elapsed > timeoutMs };
}

/**
 * 메시지 리스트 length 증가가 "실제 새 메시지 도착"인지 판정 — 자동 하단 스크롤/언리드 카운트 게이트.
 * 점프(reply-quote·스레드·내 알림)는 `/context` fetch로 메시지 세트를 ±윈도우로 통째 교체하므로 length가
 * 늘지만 이는 새 메시지가 아니다. 점프 진행 중(jumpPending)엔 false를 반환해, 새-메시지 자동 하단 스크롤이
 * 점프의 센터 스크롤을 덮어써 타겟에 도달 못 하고 바닥에 고착되는 회귀를 막는다.
 */
export function isNewMessageAppend(added: number, jumpPending: boolean): boolean {
  return added > 0 && !jumpPending;
}

/**
 * DragEvent가 OS 파일 드래그인지 — `dataTransfer.types`에 'Files'가 있으면 true.
 * 텍스트 선택·요소(채널 정렬 등) 드래그엔 false라, 파일 드롭존 오버레이를 파일에만 띄우는 게이트로 쓴다.
 * `dataTransfer.types`는 브라우저별로 string[] 또는 DOMStringList(ArrayLike)라 Array.from으로 정규화.
 */
export function isFileDrag(types: ArrayLike<string> | null | undefined): boolean {
  if (!types) return false;
  return Array.from(types).includes('Files');
}

/**
 * 검색 API URL의 query string을 `URLSearchParams`로 빌드.
 *
 * - `q`는 항상 포함 (호출 측이 query.length 검증 후 호출)
 * - `channelId`/`from`/`hasAttachments`는 truthy일 때만 set
 * - `to`는 `${to}${SEARCH_TO_END_OF_DAY_SUFFIX}`로 변환 (inclusive end-of-day)
 * - `hasAttachments`가 true면 'true' 문자열로 set, false면 omit (서버는 query 유무로 판단)
 */
export function buildSearchQueryParams(
  query: string,
  filters: SearchFilters,
  opts: { limit?: number; offset?: number; classId?: string | null } = {},
): URLSearchParams {
  const params = new URLSearchParams({ q: query });
  if (filters.channel) params.set('channelId', filters.channel);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', `${filters.to}${SEARCH_TO_END_OF_DAY_SUFFIX}`);
  if (filters.hasAttachments) params.set('hasAttachments', 'true');
  if (filters.userId) params.set('userId', filters.userId);
  if (opts.limit != null) params.set('limit', String(opts.limit));
  if (opts.offset) params.set('offset', String(opts.offset)); // offset 0은 omit (첫 페이지)
  if (opts.classId) params.set('classId', opts.classId); // 클래스 스코프 검색 (null/미지정이면 글로벌)
  return params;
}

/**
 * DM 채널명(`dm:{a}:{b}`)에서 상대방(=selfId 아닌 쪽) userId 추출.
 * 형식 불일치 또는 selfId 미포함이면 null.
 */
export function dmPartnerId(channelName: string, selfId: string): string | null {
  if (!channelName.startsWith('dm:')) return null;
  const parts = channelName.split(':');
  if (parts.length !== 3) return null;
  const a = parts[1] as string;
  const b = parts[2] as string;
  if (a === selfId) return b;
  if (b === selfId) return a;
  return null;
}

/** 검색 결과 카드용 날짜+시:분 (초 없음). 예: `2026. 5. 27. 오후 10:31`. */
export function formatSearchResultDateTime(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString('ko-KR')} ${d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}`;
}

/** 다음 페이지 검색 결과를 기존 결과에 append, id 기준 중복 제거(순서 보존). */
export function mergeSearchResults(prev: SearchResult[], next: SearchResult[]): SearchResult[] {
  const seen = new Set(prev.map((x) => x.id));
  const merged = [...prev];
  for (const item of next) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

// ─── MemberPanel: 멤버 패널 렌더 helpers ───
//
// 별도 ROLE_NAME_COLORS 상수가 필요한 이유: MessageList의 발신자 이름은
// "알 수 없는 역할 = text-white"로 fallback해 매핑 누락을 시각적으로 노출하지만,
// 멤버 패널은 항상 알려진 역할만 들어와 fallback이 STUDENT 톤(text-zinc-300)이 안전.
// STUDENT 색도 다름(zinc-200 vs zinc-300) — 메시지 본문 옆 vs 사이드바 가독성 차이.

/** 멤버 패널 이름 텍스트 컬러 — STUDENT는 zinc-300(중립), 그 외 역할별 액센트. */
export const MEMBER_ROLE_NAME_COLORS: Record<ClassRole, string> = {
  INSTRUCTOR: 'text-yellow-700 dark:text-yellow-400',
  ASSISTANT: 'text-cyan-700 dark:text-cyan-400',
  MANAGER: 'text-blue-700 dark:text-blue-400',
  MENTOR: 'text-green-700 dark:text-green-400',
  STUDENT: 'text-hover-foreground',
};

const MEMBER_ROLE_NAME_DIMMED = 'text-faint-foreground';
const MEMBER_ROLE_NAME_FALLBACK = 'text-hover-foreground';

/**
 * 멤버 패널 이름 색 — `dimmed`(오프라인 멤버)이면 회색, 아니면 역할별 색,
 * 알 수 없는 역할은 STUDENT 톤(zinc-300)으로 fallback.
 */
export function getMemberRoleNameColorClass(role: string | null | undefined, opts: { dimmed?: boolean } = {}): string {
  if (opts.dimmed) return MEMBER_ROLE_NAME_DIMMED;
  if (!role) return MEMBER_ROLE_NAME_FALLBACK;
  return MEMBER_ROLE_NAME_COLORS[role as ClassRole] ?? MEMBER_ROLE_NAME_FALLBACK;
}

/** 멤버 액션 메뉴 폭(px) — clampMenuPosition 기본값 + DOM `style.width` 일치. */
export const MEMBER_ACTION_MENU_WIDTH_PX = 180;
/** 멤버 액션 메뉴 높이 추정(px) — kick confirm 펼친 상태 기준. */
export const MEMBER_ACTION_MENU_HEIGHT_PX = 200;

/**
 * 멤버 패널 액션 메뉴 위치 clamp — 클릭 좌표가 viewport 끝에 닿아도 메뉴가
 * 화면 밖으로 잘리지 않도록 `Math.min`으로 left/top 고정.
 *
 * `Math.min(x, viewportWidth - menuWidth)`만 쓰는 것은 의도적: 클릭이 좌상단(0,0) 근처면
 * x가 음수로 떨어지지 않으므로 max(0, …) clamp는 불필요. 음수 좌표를 만드는 입력은
 * caller가 차단(클릭 이벤트 좌표는 항상 ≥0).
 */
export function clampMenuPosition(opts: {
  x: number;
  y: number;
  viewportWidth: number;
  viewportHeight: number;
  menuWidth?: number;
  menuHeight?: number;
}): { left: number; top: number } {
  const { x, y, viewportWidth, viewportHeight } = opts;
  const menuWidth = opts.menuWidth ?? MEMBER_ACTION_MENU_WIDTH_PX;
  const menuHeight = opts.menuHeight ?? MEMBER_ACTION_MENU_HEIGHT_PX;
  return {
    left: Math.min(x, viewportWidth - menuWidth),
    top: Math.min(y, viewportHeight - menuHeight),
  };
}

/**
 * 멤버 목록을 role별로 그룹핑. `role`이 falsy면 'STUDENT' 키로 묶음(서버에서
 * role 누락 데이터가 들어와도 패널 자체가 빈 그룹으로 안 깨지도록).
 */
export function groupMembersByRole<T extends { role: string }>(members: T[]): Record<string, T[]> {
  return members.reduce<Record<string, T[]>>((acc, m) => {
    const role = m.role || 'STUDENT';
    if (!acc[role]) acc[role] = [];
    acc[role].push(m);
    return acc;
  }, {});
}

/**
 * role 키들을 표시 순서(`ROLE_ORDER`)대로 정렬. 알 수 없는 키는 9로 처리해 끝으로 보냄.
 *
 * ROLE_ORDER는 shared에 있지만 import 사이클 회피와 caller-side simplicity를 위해
 * 호출자가 ROLE_ORDER를 주입하는 형태로 둠 — 테스트가 외부 의존 없이 결정적.
 */
export function sortRoleKeysByOrder(roles: string[], order: Record<string, number>): string[] {
  return [...roles].sort((a, b) => (order[a] ?? 9) - (order[b] ?? 9));
}

/**
 * 멤버 목록을 온라인/오프라인 두 그룹으로 분할. `getStatus(userId) === 'offline'`이면
 * offline, 그 외 모든 상태(online/away/busy)는 online으로 간주.
 */
export function partitionMembersByOnline<T extends { userId: string }>(
  members: T[],
  getStatus: (userId: string) => string,
): { online: T[]; offline: T[] } {
  const online: T[] = [];
  const offline: T[] = [];
  for (const m of members) {
    if (getStatus(m.userId) === 'offline') offline.push(m);
    else online.push(m);
  }
  return { online, offline };
}

/** 멤버 패널 정렬 모드 — 'enrolled'(가입순, API 순서) | 'name'(이름 가나다). */
export type MemberSortMode = 'enrolled' | 'name';

/** 정렬 모드 저장 키(safeLocalStorage). */
export const MEMBER_SORT_STORAGE_KEY = 'campfire:member-sort';

/** 저장된 문자열을 안전하게 MemberSortMode로 — 알 수 없으면 기본 'name'(이름순). */
export function parseMemberSortMode(raw: string | null | undefined): MemberSortMode {
  return raw === 'enrolled' ? 'enrolled' : 'name';
}

/**
 * 멤버 정렬 — 'name'이면 이름 가나다('ko'), 'enrolled'면 입력(가입) 순서 유지.
 * 온/오프라인 분할(partitionMembersByOnline) 후 각 묶음에 적용한다. 입력은 mutate하지 않음.
 */
export function sortMembersBy<T extends { name: string }>(members: readonly T[], mode: MemberSortMode): T[] {
  if (mode === 'name') return [...members].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  return [...members];
}

/**
 * 붙여넣은 텍스트가 코드 블록일 가능성(보수적). 여러 줄 + 강한 코드 구조 신호가 있을 때만 true.
 *
 * 일반 산문 오인 방지가 최우선: 세미콜론 하나, 중괄호 하나, "return/class" 같은 단독 단어로는
 * 트리거하지 않는다. 들여쓰기 또는 코드 구조 패턴(줄 끝 중괄호, 화살표 함수, 선언+대입,
 * 함수/클래스 정의, import/export, 태그)이 있어야 한다. 미탐 시 사용자가 ` { } ` 버튼으로 수동 전환.
 */
export function isLikelyCode(text: string): boolean {
  if (!text.includes('\n')) return false;
  // 들여쓰기(2칸 이상 또는 탭) — 가장 강한 코드 신호
  if (/^[ \t]{2,}/m.test(text) || /\t/.test(text)) return true;
  const signals = [
    /[{}]\s*$/m,                                        // 줄 끝이 { 또는 } (산문에 드묾)
    /=>/,                                               // 화살표 함수
    /\b(const|let|var)\s+[\w$]+\s*=/,                   // 변수 선언+대입
    /\b(function|class|interface|def)\s+[\w$]+\s*[({]/, // 함수/클래스/인터페이스 정의
    /\bfunction\s*\(/,                                  // 익명 함수
    /^\s*(import|export)\b/m,                           // import/export 문
    /<\/?[A-Za-z][\w-]*[\s/>]/,                         // HTML/JSX 태그
  ];
  return signals.some((re) => re.test(text));
}
