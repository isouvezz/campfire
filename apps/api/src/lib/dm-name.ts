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

/** DM 채널 이름에서 두 참가자 userId를 추출. 형식 불일치 시 빈 배열. */
export function getDmParticipants(name: string): string[] {
  if (!name.startsWith('dm:')) return [];
  const parts = name.split(':');
  if (parts.length !== 3) return [];
  const [, a, b] = parts;
  if (!a || !b) return [];
  return [a, b];
}
