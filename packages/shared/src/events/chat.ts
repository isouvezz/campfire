import type { SendMessageInput } from '../schemas/message';
import type { PollDto } from '../contracts';

export interface MessageAttachmentPayload {
  id: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  url: string;
}

export interface MessagePayload {
  id: string;
  channelId: string;
  userId: string;
  userName: string;
  userAvatarUrl?: string | null;
  userRole?: string | null;
  content: string;
  createdAt: string;
  attachments?: MessageAttachmentPayload[];
  // 사이드바 멘션 카운트용 권위 신호 — 서버가 해석한 멘션 대상(그룹원∩가시 + @user 검증분, 발신자 제외).
  mentionedUserIds?: string[];
  // @all 멘션 — 채널 가시 사용자 전원 대상(큰 배열 회피 위해 플래그).
  mentionsEveryone?: boolean;
  // DM 채널 메시지 — 수신자는 항상 카운트.
  isDirectMessage?: boolean;
  // 투표 메시지 — 생성 즉시 실시간 표시용 poll 데이터.
  poll?: PollDto;
  // 인라인 답장이 참조하는 원본 메시지 요약. 없으면 null.
  replyTo?: { id: string; userName: string; preview: string; hasAttachment: boolean; isDeleted: boolean } | null;
}

export interface MessageEditPayload {
  id: string;
  channelId: string;
  content: string;
  updatedAt: string;
}

export interface MessageDeletePayload {
  id: string;
  channelId: string;
}

export interface TypingPayload {
  channelId: string;
  userId: string;
  userName: string;
}

export interface ChatClientEvents {
  'chat:message:send': (
    payload: SendMessageInput,
    ack: (result: { ok: true; messageId: string; userId: string; userName: string; userAvatarUrl: string | null; userRole: string | null; replyTo: { id: string; userName: string; preview: string; hasAttachment: boolean; isDeleted: boolean } | null } | { ok: false; error: string }) => void,
  ) => void;
  'chat:message:edit': (
    payload: { messageId: string; content: string },
    ack: (result: { ok: true } | { ok: false; error: string }) => void,
  ) => void;
  'chat:message:delete': (
    payload: { messageId: string },
    ack: (result: { ok: true } | { ok: false; error: string }) => void,
  ) => void;
  'chat:channel:join': (channelId: string) => void;
  'chat:channel:leave': (channelId: string) => void;
  'chat:typing:start': (channelId: string) => void;
  'chat:reaction:toggle': (
    payload: { messageId: string; emoji: string },
    ack: (result: { ok: true } | { ok: false; error: string }) => void,
  ) => void;
}

export interface ThreadReplyNotificationPayload {
  notificationId: string;
  messageId: string;
  parentMessageId: string;
  channelId: string;
  classId: string | null;
  channelType: string;
  parentAuthorName: string;
  replyAuthor: { id: string; name: string; avatarUrl: string | null };
  replyPreview: string;
  createdAt: string;
}

export interface ChatServerEvents {
  'chat:message:received': (payload: MessagePayload) => void;
  'chat:message:edited': (payload: MessageEditPayload) => void;
  'chat:message:deleted': (payload: MessageDeletePayload) => void;
  'chat:typing': (payload: TypingPayload) => void;
  'chat:reaction:updated': (payload: { messageId: string; channelId: string }) => void;
  'chat:thread:reply': (payload: ThreadReplyNotificationPayload) => void;
}
