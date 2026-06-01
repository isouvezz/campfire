export interface MentionEvent {
  userName: string;
  content: string;
  channelId: string;
  classId: string | null;
  isDirectMessage: boolean;
  channelName?: string;
}

export interface PushPayload {
  title: string;
  body: string;
  data: { url: string };
}

/** 멘션/DM 이벤트 → 푸시 페이로드(제목·본문·딥링크 경로). */
export function buildPushPayload(e: MentionEvent): PushPayload {
  const title = e.isDirectMessage
    ? `${e.userName}님의 메시지`
    : `${e.userName}님이 회원님을 멘션했습니다`;
  const body = e.content.slice(0, 100);
  const sub = e.isDirectMessage ? 'dm' : 'chat';
  const url = e.classId ? `/c/${e.classId}/${sub}/${e.channelId}` : `/dm/${e.channelId}`;
  return { title, body, data: { url } };
}
