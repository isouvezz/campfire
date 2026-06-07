import type { PrismaClient } from '@prisma/client';

/**
 * 사용자가 메시지 실시간 수신을 위해 socket room 구독해야 할 channel id 목록.
 * - enrollment 클래스의 비-DM 채널: 공개는 전부, 비공개는 canAccess 통과분만.
 * - 참여 중인 DM(type='DM', name에 userId 포함).
 *
 * canAccess·isDmParticipant를 주입받아 단위 테스트 가능하게 한다.
 */
export type CanAccessFn = (ctx: {
  prisma: PrismaClient;
  channelId: string;
  userId: string;
  enrollment: { role: string };
  userRole?: string;
}) => Promise<boolean>;

export type IsDmParticipantFn = (name: string, userId: string) => boolean;

export async function resolveSubscribedChannelIds(
  prisma: PrismaClient,
  userId: string,
  userRole: string,
  canAccess: CanAccessFn,
  isDmParticipant: IsDmParticipantFn,
): Promise<string[]> {
  const enrollments = await prisma.enrollment.findMany({
    where: { userId },
    select: { classId: true, role: true },
  });

  const ids: string[] = [];

  for (const e of enrollments) {
    const channels = await prisma.channel.findMany({
      where: { classId: e.classId, type: { not: 'DM' }, isArchived: false },
      select: { id: true, isPrivate: true },
    });
    for (const ch of channels) {
      if (ch.isPrivate) {
        const ok = await canAccess({
          prisma,
          channelId: ch.id,
          userId,
          enrollment: { role: e.role },
          userRole,
        });
        if (!ok) continue;
      }
      ids.push(ch.id);
    }
  }

  const dms = await prisma.channel.findMany({
    where: { type: 'DM', name: { contains: userId } },
    select: { id: true, name: true },
  });
  for (const dm of dms) {
    if (isDmParticipant(dm.name, userId)) ids.push(dm.id);
  }

  return [...new Set(ids)];
}
