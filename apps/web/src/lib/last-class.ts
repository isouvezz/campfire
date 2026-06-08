/** 마지막 방문 클래스 쿠키 — 미들웨어가 `/c/{classId}/*` 진입 시 세팅하고, `/c` 진입 페이지가
 *  읽어 다음 접속 시 해당 클래스로 복귀시킨다. 서버에서만 읽으므로 httpOnly. */
export const LAST_CLASS_COOKIE = 'last_class_id';

/** `/c/{classId}/...`(또는 `/c/{classId}`) 경로에서 classId를 추출. 그 외(bare `/c` 포함)면 null. */
export function extractClassIdFromPath(pathname: string): string | null {
  const m = /^\/c\/([^/]+)(?:\/|$)/.exec(pathname);
  return m?.[1] ?? null;
}

/**
 * 앱 진입 시 착지할 classId 결정.
 * 마지막 방문(쿠키)이 현재 수강 목록에 있으면 그것, 아니면 첫 클래스(목록 선두), 수강 없으면 null.
 * (탈퇴·삭제로 쿠키 클래스가 목록에 없으면 자동 폴백.)
 */
export function pickEntryClassId(
  cookieClassId: string | null | undefined,
  enrolledClassIds: string[],
): string | null {
  if (cookieClassId && enrolledClassIds.includes(cookieClassId)) return cookieClassId;
  return enrolledClassIds[0] ?? null;
}
