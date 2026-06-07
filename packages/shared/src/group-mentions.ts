import type { Prisma, PrismaClient } from '@prisma/client';

/**
 * 그룹 멘션 수신자 그룹 id 해석 — 본문 추출 slug(레거시)·id(신규) + 명시 id의 합집합 중
 * 해당 classId에 속한 그룹만 유효. 소켓/REST/스케줄러 공용(경로 간 동작 일치 보장).
 */
export async function resolveMentionedGroupIds(
  prisma: PrismaClient | Prisma.TransactionClient,
  classId: string,
  opts: { slugs?: string[]; ids?: string[] },
): Promise<string[]> {
  const slugs = opts.slugs ?? [];
  const ids = opts.ids ?? [];
  if (slugs.length === 0 && ids.length === 0) return [];
  const groups = await prisma.group.findMany({
    where: {
      classId,
      OR: [
        ...(slugs.length > 0 ? [{ slug: { in: slugs } }] : []),
        ...(ids.length > 0 ? [{ id: { in: ids } }] : []),
      ],
    },
    select: { id: true },
  });
  return Array.from(new Set(groups.map((g) => g.id)));
}
