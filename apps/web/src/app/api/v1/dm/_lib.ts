// Pure helpers extracted from dm/route.ts + dm/[channelId]/route.ts so the
// channel-name encoding / participant resolution / hide-reactivate logic can be
// unit-tested without spinning up Prisma or NextAuth.
//
// Why: DM 채널명은 "dm:{userIdA}:{userIdB}" (정렬된 두 userId) 형태가 단일 source of truth고,
// 이 형식을 잘못 만들면 (a) 동일 두 사용자에게 두 개의 DM 채널이 생기거나 (b) 참가자 검증이
// 무너져 본인 아닌 채널에 hide DELETE를 허용하는 보안 사고로 이어진다. 그래서 인라인이 아니라
// 헬퍼로 분리해 boundary 케이스(자기 자신 DM, 셋 이상 ':' 포함, 길이 부족 등)를 명시적으로 잡는다.

/** DM 채널명 prefix — "dm:" 으로 시작해야만 DM 채널로 인정. */
export const DM_NAME_PREFIX = 'dm:';

/**
 * 두 userId로 DM 채널명을 만든다. 항상 정렬해 "dm:{min}:{max}" 형태가 되도록 — 같은 두 사용자
 * 사이의 DM은 어떤 쪽이 먼저 호출하든 동일한 이름이 되어 채널 중복 생성을 막는다.
 *
 * 자기 자신과의 DM은 호출 측 책임 — 여기선 sort 후 동일 ID 두 번 들어간 이상한 채널명을 만들 수 있어
 * 호출 전에 별도 검증 (route.ts의 `body.targetUserId === session.user.id` 가드)이 필요하다.
 */
export function buildDmChannelName(userIdA: string, userIdB: string): string {
  const [first, second] = [userIdA, userIdB].sort();
  return `${DM_NAME_PREFIX}${first}:${second}`;
}

/**
 * DM 채널명에서 currentUser가 아닌 상대방 userId 1개를 뽑는다. 정상 형식은 "dm:a:b"라 split 시
 * ['dm', a, b] 3개 토큰이 나오고, 그중 'dm'/currentUserId 이 아닌 첫 토큰을 반환.
 *
 * 잘못된 형식(접두 누락, 셋 이상의 userId, currentUser가 채널에 포함 안 됨, 자기끼리만 들어간 채널)은
 * null로 — 호출 측은 이걸 보고 "이건 내 DM이 아니다"라고 판단해 응답에서 제외하면 된다.
 */
export function parseDmOtherUserId(name: string, currentUserId: string): string | null {
  if (!name.startsWith(DM_NAME_PREFIX)) return null;
  const parts = name.split(':');
  // 정상이면 ['dm', userA, userB] 정확히 3개. 그보다 많으면 형식 오염, 적으면 ID 누락.
  if (parts.length !== 3) return null;
  const userA = parts[1];
  const userB = parts[2];
  // strict noUncheckedIndexedAccess 우회 — length===3 가드 후에도 인덱스 접근은 string|undefined.
  if (!userA || !userB) return null;
  // currentUser가 채널의 두 참가자 중 하나여야 함 — 아니면 권한 없음 → null.
  if (userA !== currentUserId && userB !== currentUserId) return null;
  // 자기 자신끼리만 들어간 비정상 채널(예: dm:alice:alice)은 상대를 특정 못 함 → null.
  if (userA === userB) return null;
  return userA === currentUserId ? userB : userA;
}

/**
 * 채널명에 currentUser가 포함되어 있는지 — DELETE(hide) 권한 체크에 사용.
 * `name.includes(userId)` 단순 substring 매칭은 다른 userId가 우연히 본인 ID를 substring으로
 * 포함할 때 false-positive가 나므로, 채널명을 정식으로 split해서 정확히 일치하는 토큰이 있을
 * 때만 true.
 */
export function isDmParticipant(name: string, userId: string): boolean {
  if (!name.startsWith(DM_NAME_PREFIX)) return false;
  const parts = name.split(':');
  if (parts.length !== 3) return false;
  return parts[1] === userId || parts[2] === userId;
}

/**
 * hide된 DM 채널 중 마지막 메시지가 hidden 시점 이후에 있다면 자동 reactivate(=hide 해제)할 ID 목록.
 *
 * Why: A 정책(각자 hide). 한 번 hide해도 상대가 새 메시지를 보내면 다시 보여야 한다. 새 메시지가
 * hide 시점보다 strict-after일 때만 reactivate — 동시 발생(=)은 reactivate 안 함(보수적: 이미
 * 본 메시지일 가능성이 있어 자동 복귀로 사용자를 놀라게 하지 않음).
 */
export function computeReactivateIds(
  hides: ReadonlyArray<{ channelId: string; hiddenAt: Date }>,
  lastMessageMap: ReadonlyMap<string, Date | null>,
): string[] {
  const out: string[] = [];
  for (const hide of hides) {
    const lastAt = lastMessageMap.get(hide.channelId);
    if (lastAt && lastAt > hide.hiddenAt) {
      out.push(hide.channelId);
    }
  }
  return out;
}

/**
 * reactivate 처리 후에도 여전히 hide 상태로 남는 채널 ID Set — `findMany`의 `notIn` 절에 그대로 사용.
 * Set으로 반환하는 이유: O(1) `has()` 조회를 호출 측이 추가 가공 없이 활용할 수 있어서.
 */
export function computeRemainingHiddenIds(
  hides: ReadonlyArray<{ channelId: string }>,
  reactivatedIds: ReadonlyArray<string>,
): Set<string> {
  const reactivatedSet = new Set(reactivatedIds);
  return new Set(hides.filter((h) => !reactivatedSet.has(h.channelId)).map((h) => h.channelId));
}

/** GET /api/v1/dm 응답 한 행의 shape — 라우트 핸들러가 클라이언트에 보내는 contract. */
export interface DmListItem {
  channelId: string;
  otherUser: { id: string; name: string; avatarUrl?: string | null };
  // id는 내 활동 허브에서 DM을 읽음 처리(POST /channels/:id/read {messageId})할 때 필요.
  lastMessage: { id: string; content: string; createdAt: Date } | null;
  lastMessageAt: string;
}

/** 응답 직렬화 직전에 채널 1개를 사용자 친화적 형태로 매핑. lastMessageAt은 fallback으로 channel.createdAt. */
export function buildDmListItem(args: {
  channelId: string;
  otherUser: { id: string; name: string; avatarUrl?: string | null };
  lastMessage: { id: string; content: string; createdAt: Date } | null;
  channelCreatedAt: Date;
}): DmListItem {
  const lastMessageAt = args.lastMessage?.createdAt ?? args.channelCreatedAt;
  return {
    channelId: args.channelId,
    otherUser: args.otherUser,
    lastMessage: args.lastMessage,
    lastMessageAt: lastMessageAt.toISOString(),
  };
}

/**
 * 알 수 없는/탈퇴한 사용자 fallback. otherUser가 DB에서 사라졌어도 응답은 정상적으로 나가게 —
 * 클라이언트는 "Unknown" 라벨을 보여주고, 채팅 자체는 막지 않는다.
 */
export function unknownUserFallback(userId: string): { id: string; name: string } {
  return { id: userId, name: 'Unknown' };
}

/**
 * POST /api/v1/dm 입력 검증 결과. 성공이면 `targetUserId`가 보장되고, 실패이면 응답 상태/코드/메시지가
 * 한 객체에 모여 라우트 핸들러는 `NextResponse.json({ error: { code, message } }, { status })` 한 줄
 * dispatch만 하면 된다 — magic string과 magic status 분기를 helper에 가둔다.
 */
export type ValidateCreateDmResult =
  | { ok: true; targetUserId: string }
  | { ok: false; code: 'VALIDATION_ERROR'; message: string; status: 400 };

/**
 * POST 바디 검증 — 두 가지 거절 사유:
 *  - targetUserId가 없거나 빈 문자열 → "targetUserId required"
 *  - targetUserId === currentUserId  → "Cannot DM yourself" (자기 자신 DM 차단; buildDmChannelName이
 *    'dm:alice:alice' 같은 비정상 채널을 만들 수 있는 입력 가드와 짝)
 *
 * 상태 코드 400은 두 분기 모두에서 동일 — 호출 측은 status 분기를 신경쓰지 않아도 된다.
 */
export function validateCreateDmInput(
  body: { targetUserId?: string | null | undefined },
  currentUserId: string,
): ValidateCreateDmResult {
  if (!body.targetUserId) {
    return { ok: false, code: 'VALIDATION_ERROR', message: 'targetUserId required', status: 400 };
  }
  if (body.targetUserId === currentUserId) {
    return { ok: false, code: 'VALIDATION_ERROR', message: 'Cannot DM yourself', status: 400 };
  }
  return { ok: true, targetUserId: body.targetUserId };
}

/**
 * Prisma `findMany` where 절의 부분 — hidden 채널이 없으면 빈 객체 spread, 있으면 `{ id: { notIn } }`
 * 을 spread해 base where에 결합한다. 빈-vs-비빈 분기 inline ternary가 라우트에 흩어지지 않도록 단일 source.
 */
export function buildHiddenIdsNotInClause(
  hiddenChannelIds: ReadonlySet<string>,
): { id: { notIn: string[] } } | Record<string, never> {
  if (hiddenChannelIds.size === 0) return {};
  return { id: { notIn: [...hiddenChannelIds] } };
}

/**
 * Prisma `groupBy({ by: ['channelId'], _max: { createdAt: true } })` 결과를 channelId → lastCreatedAt
 * Map으로 변환. `_max.createdAt`은 그룹의 모든 createdAt이 null이면 null이 될 수 있어 Date|null 보존.
 * `computeReactivateIds`에 그대로 전달 가능한 형식.
 */
export function buildLastMessageMap(
  groups: ReadonlyArray<{ channelId: string; _max: { createdAt: Date | null } }>,
): Map<string, Date | null> {
  return new Map(groups.map((g) => [g.channelId, g._max.createdAt]));
}

/**
 * 채널 목록을 순회하며 currentUser가 아닌 상대방 userId를 channelId 기준으로 모은다. parseDmOtherUserId가
 * null을 돌려준 채널(형식 오염, 권한 없음 등)은 제외 — 결과 Map은 `정상 DM 채널만`이라는 invariant.
 *
 * 제네릭 채널 shape: id+name만 있으면 호출 가능 — prisma include 결과 row가 messages 등 추가 필드를
 * 가져도 호환성 유지.
 */
export function buildChannelUserMap<T extends { id: string; name: string }>(
  channels: ReadonlyArray<T>,
  currentUserId: string,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const ch of channels) {
    const otherUserId = parseDmOtherUserId(ch.name, currentUserId);
    if (otherUserId) out.set(ch.id, otherUserId);
  }
  return out;
}

/**
 * channelUserMap의 distinct value 목록 (배치 user 조회용). 동일 사용자가 여러 채널의 상대일 수 있어
 * Set으로 중복 제거. 호출 측은 이걸 prisma `findMany({ where: { id: { in: [...] } } })`에 그대로 사용.
 */
export function uniqueOtherUserIds(channelUserMap: ReadonlyMap<string, string>): string[] {
  return [...new Set(channelUserMap.values())];
}

/**
 * DELETE /api/v1/dm/[channelId] (hide) 사전 검증 결과. 세 가지 거절 사유를 discriminated union으로 통합 —
 * 라우트 핸들러는 채널을 prisma에서 조회한 결과만 넘기면 status/code/message가 한 객체로 반환되어
 * `NextResponse.json({ error }, { status })` 한 줄 dispatch만 하면 된다.
 *
 * Why: validateCreateDmInput과 동일 패턴으로 정렬해 두 라우트의 검증 코드 형태가 일관 — 새 거절 사유를
 * 추가할 때 union에 한 줄만 더하면 된다. 인라인 if-else 3개를 helper로 모으면서 invariant이 중앙화된다:
 *  (1) 채널이 존재하지 않으면 NOT_FOUND/404
 *  (2) DM 타입이 아니면 BAD_REQUEST/400 (예: 일반 클래스 채널 ID로 hide 시도)
 *  (3) 본인이 채널 참가자가 아니면 FORBIDDEN/403 (다른 사람 DM의 hide 차단)
 */
export type ValidateDmHideResult =
  | { ok: true }
  | { ok: false; code: 'NOT_FOUND'; message: string; status: 404 }
  | { ok: false; code: 'BAD_REQUEST'; message: string; status: 400 }
  | { ok: false; code: 'FORBIDDEN'; message: string; status: 403 };

/**
 * DM hide 권한 검증 — 순서가 중요:
 *  - null 체크가 가장 먼저 (이후 단계에서 channel 접근 안전).
 *  - type 체크가 participant 체크보다 먼저 (DM이 아닌 채널은 isDmParticipant이 항상 false 반환해 FORBIDDEN
 *    이 나오므로 사용자에게 잘못된 메시지가 갈 수 있음 — DM이 아니면 BAD_REQUEST를 우선 반환).
 *
 * channel shape는 `{ type: string; name: string } | null` 최소 — prisma findUnique select가 다른 필드를
 * 추가해도 호환. type을 'DM' 리터럴로 좁히지 않은 이유: prisma enum이 string으로 surface돼 호출 측에서
 * 좁히지 않고 그대로 넘길 수 있게.
 */
export function validateDmHidePermission(
  channel: { type: string; name: string } | null,
  userId: string,
): ValidateDmHideResult {
  if (!channel) {
    return { ok: false, code: 'NOT_FOUND', message: 'Channel not found', status: 404 };
  }
  if (channel.type !== 'DM') {
    return { ok: false, code: 'BAD_REQUEST', message: 'Not a DM channel', status: 400 };
  }
  if (!isDmParticipant(channel.name, userId)) {
    return { ok: false, code: 'FORBIDDEN', message: 'Not a participant of this DM', status: 403 };
  }
  return { ok: true };
}
