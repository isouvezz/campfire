import { mentionLinksToPlainText } from '@campfire/shared';

export interface MentionEvent {
  userName: string;
  content: string;
  channelId: string;
  classId: string | null;
  isDirectMessage: boolean;
  channelName?: string;
  /** false면 멘션이 아닌 '전체(ALL)' 구독 알림 — 제목을 "멘션했습니다" 대신 일반 메시지로. 기본 true(기존 멘션 동작). */
  mentioned?: boolean;
}

export interface PushPayload {
  title: string;
  body: string;
  data: { url: string };
}

/** 멘션/DM 이벤트 → 푸시 페이로드(제목·본문·딥링크 경로). */
export function buildPushPayload(e: MentionEvent): PushPayload {
  const title = e.isDirectMessage || e.mentioned === false
    ? `${e.userName}님의 메시지`
    : `${e.userName}님이 회원님을 멘션했습니다`;
  // 멘션 임베드 링크(`[@이름](mention:id)`)를 평문(`@이름`)으로 환원 후 자른다(자르기 전 변환 — 링크 중간 절단 방지).
  const body = mentionLinksToPlainText(e.content).slice(0, 100);
  const sub = e.isDirectMessage ? 'dm' : 'chat';
  const url = e.classId ? `/c/${e.classId}/${sub}/${e.channelId}` : `/dm/${e.channelId}`;
  return { title, body, data: { url } };
}
