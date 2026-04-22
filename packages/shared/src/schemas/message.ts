import { z } from 'zod';

export const SendMessageSchema = z.object({
  channelId: z.string().uuid(),
  content: z.string().min(1).max(2000),
});

export type SendMessageInput = z.infer<typeof SendMessageSchema>;

export const MessageCursorSchema = z.object({
  channelId: z.string().uuid(),
  cursor: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(100).default(50),
});

export type MessageCursorInput = z.infer<typeof MessageCursorSchema>;
