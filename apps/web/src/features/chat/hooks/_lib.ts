// Pure helpers for chat hooks — useMessages 송신 파이프라인 (rate limit + optimistic
// 메시지 + temp/failed id 분류)을 단위 테스트 가능한 함수로 추출.
//
// useMessages.ts의 sendMessage 안 인라인 로직(슬라이딩 윈도우 prune + cap 검사,
// 'temp-${Date.now()}' 매직 string, 'failed-${tempId}' rename, optimistic 첨부 매핑,
// 옵티미스틱 MessageDto 빌드)을 노출 — race-prone 경로라 회귀 시 사용자 화면에서
// "발신자 이름이 빈 채로 잠깐 보임" 같은 flicker가 다시 발생할 수 있어 단위 테스트로
// 가둬둔다.
//
// MessageList/ChatPanel의 `id.startsWith('temp-')` / `'failed-'` 매직 string 5개 site도
// `isOptimisticMessageId` / `isFailedMessageId` / `isStableMessageId`로 통일.

import type { MessageDto } from '@campfire/shared';

// ──────────────────────────────────────────────────────────────────────────────
// Message id 분류 (temp-/failed- 접두 단일 source)
// ──────────────────────────────────────────────────────────────────────────────

/** 옵티미스틱(미확정) 메시지 id 접두 — `temp-${Date.now()}`. */
export const TEMP_ID_PREFIX = 'temp-';

/** 송신 실패 메시지 id 접두 — `failed-${tempId}` 형태. retry/dismiss 대상. */
export const FAILED_ID_PREFIX = 'failed-';

export function isOptimisticMessageId(id: string): boolean {
  return id.startsWith(TEMP_ID_PREFIX);
}

export function isFailedMessageId(id: string): boolean {
  return id.startsWith(FAILED_ID_PREFIX);
}

/**
 * 서버 ack가 끝난 정상 id (temp-/failed- 둘 다 아님) — markAsRead, edit-last-message 같은
 * "확정된 내 메시지만" 대상 로직에서 사용.
 */
export function isStableMessageId(id: string): boolean {
  return !isOptimisticMessageId(id) && !isFailedMessageId(id);
}

/** Date.now()를 그대로 받아 temp- id를 만든다 (tempId는 useMessages 내부에서 ack 매칭 키). */
export function makeTempId(now: number = Date.now()): string {
  return `${TEMP_ID_PREFIX}${now}`;
}

/**
 * tempId를 failed id로 변환. 입력이 temp-로 시작하지 않으면 그대로 접두만 붙여
 * `failed-<input>`으로 폴백 — 호출 측에서 잘못 호출해도 retry 흐름이 죽지 않게.
 */
export function makeFailedId(tempId: string): string {
  return `${FAILED_ID_PREFIX}${tempId}`;
}

// ──────────────────────────────────────────────────────────────────────────────
// 메시지 배열 윈도잉 (메모리 cap)
// ──────────────────────────────────────────────────────────────────────────────

/** 메모리 내 최대 메시지 수 (이 이상이면 오래된 메시지부터 제거). */
export const MAX_MESSAGES = 500;

/**
 * 최신순 정렬된 배열의 길이를 max 이하로 잘라낸다. 길이가 짧으면 같은 참조 반환 (불필요한
 * setState 무효 동등성 보존).
 */
export function trimMessages(msgs: MessageDto[], max: number = MAX_MESSAGES): MessageDto[] {
  return msgs.length > max ? msgs.slice(0, max) : msgs;
}

// ──────────────────────────────────────────────────────────────────────────────
// 송신 rate limit (1초 / 분 슬라이딩 윈도우)
// ──────────────────────────────────────────────────────────────────────────────

/** 1초당 최대 송신 시도 수 — 일반 채널 빈도(분당 5-10건)의 3-6배 마진. */
export const RATE_LIMIT_PER_SECOND = 3;

/** 1분당 최대 송신 시도 수. */
export const RATE_LIMIT_PER_MINUTE = 30;

/** rate limit 초과 시 사용자에게 보여줄 토스트 메시지. */
export const RATE_LIMIT_TOAST_MESSAGE = '메시지를 너무 빨리 보내고 있습니다 (1초 3건 / 분당 30건 한도)';

/**
 * 60s 이전 timestamp 제거. 입력은 변형하지 않고 새 배열 반환 — 호출 측에서 useRef.current에
 * 그대로 대입할 수 있도록.
 */
export function pruneSendTimestamps(
  timestamps: readonly number[],
  now: number,
  windowMs: number = 60_000,
): number[] {
  return timestamps.filter((t) => now - t < windowMs);
}

/**
 * 슬라이딩 윈도우 rate limit 검사. allowed=true이면 `now`가 추가된 새 timestamps 배열을
 * 함께 반환 — 호출 측은 그 배열을 그대로 ref에 대입.
 *
 * - per-second cap 우선 검사 (last 1s 내 송신 시도 수)
 * - per-minute cap이 그 다음
 * - 두 cap이 동시에 초과되면 'second'를 우선 반환 (사용자에게 더 정확한 진단 제공)
 */
export type RateLimitResult =
  | { allowed: true; timestamps: number[] }
  | { allowed: false; reason: 'second' | 'minute'; message: string };

export function checkSendRateLimit(
  timestamps: readonly number[],
  now: number,
  perSecCap: number = RATE_LIMIT_PER_SECOND,
  perMinCap: number = RATE_LIMIT_PER_MINUTE,
): RateLimitResult {
  const pruned = pruneSendTimestamps(timestamps, now);
  const lastSec = pruned.filter((t) => now - t < 1_000).length;
  if (lastSec >= perSecCap) {
    return { allowed: false, reason: 'second', message: RATE_LIMIT_TOAST_MESSAGE };
  }
  if (pruned.length >= perMinCap) {
    return { allowed: false, reason: 'minute', message: RATE_LIMIT_TOAST_MESSAGE };
  }
  return { allowed: true, timestamps: [...pruned, now] };
}

// ──────────────────────────────────────────────────────────────────────────────
// 옵티미스틱 메시지 빌더
// ──────────────────────────────────────────────────────────────────────────────

export interface OptimisticAttachmentInput {
  fileName: string;
  fileSize: number;
  mimeType: string;
  url: string;
}

export interface OptimisticAttachment extends OptimisticAttachmentInput {
  id: string;
}

/**
 * 옵티미스틱 첨부파일 — 서버 ack 전 표시용 임시 id 부여. 입력이 빈 배열/undefined이면
 * undefined 반환 (MessageDto.attachments는 optional 필드).
 *
 * 첨부도 옵티미스틱 단계에 포함시키는 이유: 서버 ack 후 메시지 높이가 자라면 새 메시지 추가
 * useEffect의 scrollIntoView가 이미 지나간 시점이 되어 첨부 영역이 viewport 아래로 묻힌다.
 */
export function buildOptimisticAttachments(
  tempId: string,
  attachments?: readonly OptimisticAttachmentInput[],
): OptimisticAttachment[] | undefined {
  if (!attachments?.length) return undefined;
  return attachments.map((a, i) => ({
    id: `${tempId}-att-${i}`,
    fileName: a.fileName,
    fileSize: a.fileSize,
    mimeType: a.mimeType,
    url: a.url,
  }));
}

export interface OptimisticSender {
  id?: string;
  name?: string;
  role?: string;
}

/**
 * 옵티미스틱 MessageDto 빌더. createdAt/updatedAt은 동일 ISO를 사용해야 한다 — 별도로
 * `new Date().toISOString()`을 두 번 호출하면 ms 경계를 가로지를 때 1ms 차이로 isEdited=true가
 * 잘못 평가되어 "(수정됨)"이 잘못 표시되는 race가 있다.
 *
 * sender가 race로 비어있으면 빈 문자열 폴백 — server ack가 정확한 정보로 갱신해 visual flicker는
 * isSameGroup의 temp-+빈 userId 보호로 차단.
 */
export function buildOptimisticMessage(args: {
  tempId: string;
  channelId: string;
  content: string;
  attachments?: readonly OptimisticAttachmentInput[];
  sender?: OptimisticSender;
  isoNow: string;
}): MessageDto {
  const { tempId, channelId, content, attachments, sender, isoNow } = args;
  return {
    id: tempId,
    channelId,
    userId: sender?.id ?? '',
    userName: sender?.name ?? '',
    userRole: sender?.role,
    content,
    attachments: buildOptimisticAttachments(tempId, attachments),
    createdAt: isoNow,
    updatedAt: isoNow,
  };
}

// ──────────────────────────────────────────────────────────────────────────────
// 사이드바 멘션 카운트 — 수신 메시지가 "나에 대한 멘션"인지 판정 (순수)
// ──────────────────────────────────────────────────────────────────────────────

/** chat:message:received payload 중 멘션 판정에 필요한 부분(서버 권위 신호). */
export interface MentionSignal {
  mentionedUserIds?: string[];
  mentionsEveryone?: boolean;
  isDirectMessage?: boolean;
}

/**
 * 수신 메시지가 현재 사용자에게 멘션 카운트를 올려야 하는지 판정.
 *
 * 권위 있는 서버 신호로만 판단(본문 이름 문자열 매칭 금지):
 * - DM 채널 메시지(`isDirectMessage`) → 항상 카운트
 * - `@all`(`mentionsEveryone`) → 카운트
 * - 멘션 대상 목록(`mentionedUserIds`, 그룹원∩가시 + @user 검증분)에 내 id 포함 → 카운트
 */
export function isMentionForUser(payload: MentionSignal, currentUserId: string | null | undefined): boolean {
  if (payload.isDirectMessage) return true;
  if (payload.mentionsEveryone) return true;
  if (!currentUserId) return false;
  return Array.isArray(payload.mentionedUserIds) && payload.mentionedUserIds.includes(currentUserId);
}
