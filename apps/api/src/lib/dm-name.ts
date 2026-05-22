// DM 채널 이름 구조: "dm:{userIdA}:{userIdB}" (정렬된 두 userId).
// 단순 substring 검사(name.includes(userId))는 다른 사용자 id가 우연히 substring
// 으로 매칭되거나, prefix/suffix 조작으로 위장 가능해 보안 위험.
// 구조적 파싱으로 정확히 두 참가자만 인정.

export function isDmParticipant(name: string, userId: string): boolean {
  if (!name.startsWith('dm:') || !userId) return false;
  const parts = name.split(':');
  if (parts.length !== 3) return false;
  return parts[1] === userId || parts[2] === userId;
}

/** 두 userId로 DM 채널명 생성 — "dm:{작은id}:{큰id}" (정렬해 유일성 보장). */
export function buildDmChannelName(userIdA: string, userIdB: string): string {
  const [first, second] = [userIdA, userIdB].sort();
  return `dm:${first}:${second}`;
}
