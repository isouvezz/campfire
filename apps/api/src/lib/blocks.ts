import { prisma } from './prisma.js';

/** recipient가 sender를 차단했는지 */
export async function isBlockedBy(recipientId: string, senderId: string): Promise<boolean> {
  if (!recipientId || !senderId) return false;
  const row = await prisma.userBlock.findUnique({
    where: { blockerId_blockedId: { blockerId: recipientId, blockedId: senderId } },
  });
  return !!row;
}
