import { z } from 'zod';

// 그룹 mention용 — 클라이언트가 @@슬러그를 풀스택 자동완성으로 선택할 때 groupId 포함.
// 사용자 mention은 기존대로 content string에 @사용자이름 형식 (별 mentions 활용 안 함, /api/v1/mentions가 string 매치).
// spec: docs/superpowers/specs/2026-05-07-groups.md
export const SendMessageSchema = z.object({
  channelId: z.string().min(1),
  content: z.string().min(1).max(2000),
  // 그룹 mention 시점에만 사용. 사용자 mention은 미사용. 빈 배열 default.
  mentionedGroupIds: z.array(z.string().min(1)).max(20).optional(),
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
