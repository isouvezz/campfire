/** 라운지 채팅 메시지 — DataChannel + DB 공통 타입. */
export interface LoungeChatMessage {
  id: string;
  userId: string;
  userName: string;
  userRole: string;
  text: string;
  createdAt: string; // ISO 8601
}
