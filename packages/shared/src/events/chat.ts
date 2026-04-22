import type { SendMessageInput } from '../schemas/message.js';

export interface MessagePayload {
  id: string;
  channelId: string;
  userId: string;
  userName: string;
  content: string;
  createdAt: string;
}

export interface ChatClientEvents {
  'chat:message:send': (
    payload: SendMessageInput,
    ack: (result: { ok: true; messageId: string } | { ok: false; error: string }) => void,
  ) => void;
  'chat:channel:join': (channelId: string) => void;
  'chat:channel:leave': (channelId: string) => void;
}

export interface ChatServerEvents {
  'chat:message:received': (payload: MessagePayload) => void;
}
