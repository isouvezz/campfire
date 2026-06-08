import { z } from 'zod';

// 그룹 mention용 — 클라이언트가 @@슬러그를 풀스택 자동완성으로 선택할 때 groupId 포함.
// 사용자 mention은 기존대로 content string에 @사용자이름 형식 (별 mentions 활용 안 함, /api/v1/mentions가 string 매치).
// spec: docs/superpowers/specs/2026-05-07-groups.md
export const SendMessageSchema = z.object({
  channelId: z.string().min(1),
  content: z.string().min(1).max(2000),
  // 그룹 mention 시점에만 사용. 빈 배열 default.
  mentionedGroupIds: z.array(z.string().min(1)).max(20).optional(),
  // 사용자(@) mention — 에디터 멘션 노드의 userId. 서버가 채널 가시성 재검증 후 USER_MENTION 알림 fanout.
  // 본문에는 @이름(label)만 직렬화되므로 권위 있는 멘션 신호는 이 id 목록으로 전달.
  mentionedUserIds: z.array(z.string().min(1)).max(50).optional(),
  // 인용 답장 대상 메시지 id. 없으면 일반 메시지.
  replyToId: z.string().uuid().optional(),
  // 발신자가 현재 보고 있는 클래스 id(= course_id). ALEX(AI 튜터) DM 자동응답에서 어느 코스로 질의할지
  // 결정하는 데만 사용(서버가 수강 검증). 일반 채널/DM 전송엔 영향 없음.
  contextClassId: z.string().min(1).optional(),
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
