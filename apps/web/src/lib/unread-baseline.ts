// unread 기준선 결정 — 읽음 기록이 없을 때 "그 사용자가 그 채널을 볼 수 있게 된 시각"을 기준으로
// 그 이후 메시지만 안읽음으로 카운트하기 위함. 신규 입장자가 과거 전체를 안읽음으로 보던 문제 해결.
// 우선순위: 실제 읽은 시각 > 비공개 채널 직접 추가 시각 > 클래스 입장 시각 > 없음(null=전체 카운트).
export function resolveUnreadSince(input: {
  lastReadAt?: Date | null;
  channelMemberCreatedAt?: Date | null;
  enrolledAt?: Date | null;
}): Date | null {
  return input.lastReadAt ?? input.channelMemberCreatedAt ?? input.enrolledAt ?? null;
}
