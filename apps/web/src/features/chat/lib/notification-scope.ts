// '내 알림' 목록과 헤더 @ 아이콘 빨간 점을 "현재 열린 클래스"로 스코프하기 위한 순수 판정.
// 사용자가 여러 클래스에 속해도 지금 보고 있는 클래스의 알림만 보이게 한다.
//
// currentClassId가 비어있으면(현재 클래스를 알 수 없음 — 예: 어떤 클래스도 연 적 없는 신규 상태)
// 필터하지 않고 전부 통과시킨다. 안전 폴백: 알림을 통째로 숨기는 것보다 보여주는 쪽이 낫다.
export function isInCurrentClass(
  itemClassId: string | null | undefined,
  currentClassId: string | null | undefined,
): boolean {
  if (!currentClassId) return true;
  return itemClassId === currentClassId;
}

// 알림 1건이 현재 클래스 스코프에 포함되는지. DM은 클래스 종속이 아니라(채널 classId가 발신자
// 첫 enrollment로 임의 지정됨) 어느 클래스를 보고 있든 항상 표시한다. 그 외는 클래스 일치로 판정.
export function isNotificationInScope(
  item: { classId?: string | null; channelType?: string | null },
  currentClassId: string | null | undefined,
): boolean {
  if (item.channelType === 'DM') return true;
  return isInCurrentClass(item.classId, currentClassId);
}
