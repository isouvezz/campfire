/** 채팅 메시지 최대 길이 (클라이언트 고정 상수). 서버 안전망은 messages route의 동일 값. */
export const MAX_MESSAGE_LENGTH = 2000;

/** 긴 메시지를 첨부로 변환해 보낼 때 메시지 본문에 들어갈 placeholder. */
export const LONG_MESSAGE_PLACEHOLDER = '[긴 메시지 — 첨부 참조]';

export function isOverLengthLimit(content: string): boolean {
  return content.length > MAX_MESSAGE_LENGTH;
}

/** 메시지 본문을 .txt(text/plain) File로 변환한다. 업로드 인풋으로 사용. */
export function buildTextAttachmentFile(content: string): File {
  return new File([content], 'message.txt', { type: 'text/plain' });
}
