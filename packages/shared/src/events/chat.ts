import type { SendMessageInput } from '../schemas/message';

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
    ack: (result: { ok: true; messageId: string; userId: string; userName: string; userAvatarUrl: string | null; userRole: string | null } | { ok: false; error: string }) => void,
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
