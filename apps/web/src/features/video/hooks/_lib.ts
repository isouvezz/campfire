// Pure helpers extracted from useLiveKit / useBreakoutRooms so the
// token-error parsing, state reset, and breakout-room participant lookup
// can be unit-tested without React state, fetch, or socket.io.
//
// Why: 비디오 hook은 LiveKit 토큰 발급 응답·소켓 페이로드를 그대로 setState에 흘려보내는데,
// 응답 형태가 살짝 어긋나면(예: error 객체 누락, rooms 배열에 currentUser 누락) 사용자에겐
// "Connection failed" 같은 generic 메시지나 빈 화면만 남는다. 그래서 응답 파서 / 멤버십 판정 /
// 헬프 큐 dedup은 헬퍼로 분리해 boundary 케이스(에러 필드 누락, 동일 userId 중복 요청 등)를
// 명시적으로 잡는다.

/** LiveKit 토큰 API 응답에서 에러 메시지를 안전하게 뽑는다. */
export function extractTokenError(json: unknown, fallback = 'Failed to get token'): string {
  if (json && typeof json === 'object' && 'error' in json) {
    const err = (json as { error?: { message?: unknown } }).error;
    if (err && typeof err === 'object' && typeof err.message === 'string' && err.message.length > 0) {
      return err.message;
    }
  }
  return fallback;
}

/** 예외 객체에서 사용자 친화적 메시지를 뽑는다 — Error 인스턴스만 message 신뢰. */
export function extractConnectionError(e: unknown, fallback = 'Connection failed'): string {
  return e instanceof Error && e.message.length > 0 ? e.message : fallback;
}

/** 브레이크아웃 룸 페이로드와 현재 클래스 ID 일치 여부 (다른 클래스 이벤트 무시). */
export function matchesClassId(payload: { classId: string }, expected: string | null): boolean {
  if (!expected) return false;
  return payload.classId === expected;
}

interface BreakoutRoomLike {
  id: string;
  participants: string[];
}

/**
 * rooms 중 currentUser를 포함하는 룸 ID를 찾는다. 없으면 null —
 * `Array.find().id` 인라인은 strict noUncheckedIndexedAccess에서 타입이 불편하므로
 * 헬퍼로 분리해 명시적으로 null을 반환.
 */
export function findMyBreakoutRoomId<T extends BreakoutRoomLike>(rooms: T[], currentUserId: string): string | null {
  const myRoom = rooms.find((r) => r.participants.includes(currentUserId));
  return myRoom?.id ?? null;
}

/**
 * 헬프 요청 큐에 userId를 dedup하여 추가 — 동일 userId가 여러 번 클릭해도 1개만 유지하고,
 * 가장 최근 요청을 큐 끝(최신)에 둔다.
 */
export function addHelpRequest(existing: readonly string[], userId: string): string[] {
  return [...existing.filter((id) => id !== userId), userId];
}

/** 헬프 요청 큐에서 userId 제거 — 처리 완료 시 호출. */
export function removeHelpRequest(existing: readonly string[], userId: string): string[] {
  return existing.filter((id) => id !== userId);
}
