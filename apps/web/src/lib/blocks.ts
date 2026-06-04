import { prisma } from '@/lib/prisma';

/**
 * 차단한 사용자 ID 목록 조회. blockerId가 차단한 상대(blockedId)들을 반환.
 */
export async function getBlockedUserIds(blockerId: string): Promise<string[]> {
  if (!blockerId) return [];
  const rows = await prisma.userBlock.findMany({
    where: { blockerId },
    select: { blockedId: true },
  });
  return rows.map((r) => r.blockedId);
}

/**
 * senderId가 recipientId에게 차단당했는지 여부.
 */
export async function isBlockedBy(recipientId: string, senderId: string): Promise<boolean> {
  if (!recipientId || !senderId) return false;
  const blocked = await getBlockedUserIds(recipientId);
  return blocked.includes(senderId);
}
