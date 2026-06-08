import { buildReplyPreview } from '@campfire/shared';

/** 답장(replyTo) 참조 select — 메시지 create·list·context 라우트 공유. */
export const replyToSelect = {
  id: true,
  content: true,
  deletedAt: true,
  user: { select: { name: true } },
  _count: { select: { attachments: true } },
} as const;

export type ReplyToDto =
  | { id: string; userName: string; preview: string; hasAttachment: boolean; isDeleted: boolean }
  | null;

/** prisma replyTo 관계 → 클라이언트 DTO. 삭제된 원문은 내용 노출 없이 tombstone. */
export function toReplyToDto(
  r: { id: string; content: string; deletedAt: Date | null; user: { name: string }; _count: { attachments: number } } | null | undefined,
): ReplyToDto {
  if (!r) return null;
  if (r.deletedAt != null) return { id: r.id, userName: r.user.name, preview: '', hasAttachment: false, isDeleted: true };
  return { id: r.id, userName: r.user.name, preview: buildReplyPreview(r.content), hasAttachment: r._count.attachments > 0, isDeleted: false };
}
