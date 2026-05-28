/** 호출 DM 기본 문구. */
export const LECTURE_CALL_DEFAULT_MESSAGE = '수업이 곧 시작됩니다. 강의실로 들어와 주세요! 🔔';

/** 호출 메시지 최대 길이. */
const MAX_CALL_MESSAGE_LENGTH = 500;

/** 학생 id 중 현재 룸에 없는(미접속) id만 순서 보존하여 반환. */
export function computeAbsentStudentIds(studentIds: string[], presentIds: Set<string>): string[] {
  return studentIds.filter((id) => !presentIds.has(id));
}

/** 입력 메시지 정제: trim, 빈 값이면 기본 문구, 길이 상한 적용. */
export function sanitizeCallMessage(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim();
  if (trimmed.length === 0) return LECTURE_CALL_DEFAULT_MESSAGE;
  return trimmed.slice(0, MAX_CALL_MESSAGE_LENGTH);
}

/** DM 채널 canonical 이름(dm:{min}:{max}). apps/web .../dm/_lib.ts buildDmChannelName과 동일 규칙. */
export function buildDmChannelName(userIdA: string, userIdB: string): string {
  const [first, second] = [userIdA, userIdB].sort();
  return `dm:${first}:${second}`;
}

const VIEWER_MARKER = ':viewer-';
/** LiveKit identity → 원본 userId. viewer identity(userId:viewer-{nonce})는 prefix만. apps/web .../livekit-identity.ts parseUserId와 동일 규칙. */
export function parseUserId(identity: string): string {
  const idx = identity.indexOf(VIEWER_MARKER);
  return idx === -1 ? identity : identity.slice(0, idx);
}
