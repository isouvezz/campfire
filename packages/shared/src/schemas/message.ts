import { z } from 'zod';

export const SendMessageSchema = z.object({
  channelId: z.string().min(1),
  content: z.string().min(1).max(2000),
});

export type SendMessageInput = z.infer<typeof SendMessageSchema>;

export const MessageCursorSchema = z.object({
  channelId: z.string().min(1),
  cursor: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(100).default(50),
});

export type MessageCursorInput = z.infer<typeof MessageCursorSchema>;

export const EditMessageSchema = z.object({
  content: z.string().min(1).max(2000),
});

export type EditMessageInput = z.infer<typeof EditMessageSchema>;
