/**
 * LiveKit room name → { classId, channelId, kind } 파서.
 * 운영 컨벤션:
 *  - `class-{classId}`            → kind: 'video'   (강의 룸)
 *  - `class-{classId}-lounge`     → kind: 'lounge'  (라운지 룸)
 *  - `voice-{channelId}`          → kind: 'voice'   (음성 채널 룸)
 *
 * classId 자체가 대시를 포함할 수 있으므로 (예: `cls-backend-5`) `endsWith('-lounge')`
 * 우선 분기하여 lounge suffix를 먼저 strip한 뒤 classId를 추출한다.
 */
export function parseRoomName(
  name: string,
): { classId: string | null; channelId: string | null; kind: 'lounge' | 'video' | 'voice' | null } {
  if (name.startsWith('voice-')) {
    const channelId = name.slice('voice-'.length);
    return channelId
      ? { classId: null, channelId, kind: 'voice' }
      : { classId: null, channelId: null, kind: null };
  }
  if (name.endsWith('-lounge') && name.startsWith('class-')) {
    const classId = name.slice('class-'.length, -'-lounge'.length);
    return classId
      ? { classId, channelId: null, kind: 'lounge' }
      : { classId: null, channelId: null, kind: null };
  }
  if (name.startsWith('class-')) {
    const classId = name.slice('class-'.length);
    return classId
      ? { classId, channelId: null, kind: 'video' }
      : { classId: null, channelId: null, kind: null };
  }
  return { classId: null, channelId: null, kind: null };
}
