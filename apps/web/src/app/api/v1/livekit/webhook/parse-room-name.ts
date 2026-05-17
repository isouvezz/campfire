/**
 * LiveKit room name → { classId, kind } 파서.
 * 운영 컨벤션:
 *  - `class-{classId}`            → kind: 'video'   (강의 룸)
 *  - `class-{classId}-lounge`     → kind: 'lounge'  (라운지 룸)
 *
 * classId 자체가 대시를 포함할 수 있으므로 (예: `cls-backend-5`) `endsWith('-lounge')`
 * 우선 분기하여 lounge suffix를 먼저 strip한 뒤 classId를 추출한다.
 * (Phase 4a 검토 #1)
 */
export function parseRoomName(
  name: string,
): { classId: string | null; kind: 'lounge' | 'video' | null } {
  if (name.endsWith('-lounge') && name.startsWith('class-')) {
    const classId = name.slice('class-'.length, -'-lounge'.length);
    return classId ? { classId, kind: 'lounge' } : { classId: null, kind: null };
  }
  if (name.startsWith('class-')) {
    const classId = name.slice('class-'.length);
    return classId ? { classId, kind: 'video' } : { classId: null, kind: null };
  }
  return { classId: null, kind: null };
}
