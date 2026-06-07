import { describe, it, expect, vi } from 'vitest';
import { resolveMentionedGroupIds } from './group-mentions';

function makePrisma(rows: { id: string }[]) {
  return {
    group: {
      findMany: vi.fn().mockResolvedValue(rows),
    },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

describe('resolveMentionedGroupIds', () => {
  it('slugs만 있으면 slug 조건으로 조회하고 id 배열 반환', async () => {
    const prisma = makePrisma([{ id: 'g1' }, { id: 'g2' }]);
    const result = await resolveMentionedGroupIds(prisma, 'cls-1', { slugs: ['team-a', 'team-b'] });
    expect(result).toEqual(['g1', 'g2']);
    expect(prisma.group.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          classId: 'cls-1',
          OR: expect.arrayContaining([{ slug: { in: ['team-a', 'team-b'] } }]),
        }),
      }),
    );
  });

  it('ids만 있으면 id 조건으로 조회', async () => {
    const prisma = makePrisma([{ id: 'g3' }]);
    const result = await resolveMentionedGroupIds(prisma, 'cls-2', { ids: ['g3', 'g4'] });
    expect(result).toEqual(['g3']);
    expect(prisma.group.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          classId: 'cls-2',
          OR: expect.arrayContaining([{ id: { in: ['g3', 'g4'] } }]),
        }),
      }),
    );
  });

  it('slugs + ids 둘 다 있으면 OR 조건 2개', async () => {
    const prisma = makePrisma([{ id: 'g5' }, { id: 'g6' }]);
    const result = await resolveMentionedGroupIds(prisma, 'cls-3', { slugs: ['grp'], ids: ['g5'] });
    expect(result).toEqual(['g5', 'g6']);
    const call = prisma.group.findMany.mock.calls[0][0];
    expect(call.where.OR).toHaveLength(2);
  });

  it('둘 다 빈 배열이면 DB 조회 없이 [] 반환', async () => {
    const prisma = makePrisma([]);
    const result = await resolveMentionedGroupIds(prisma, 'cls-4', { slugs: [], ids: [] });
    expect(result).toEqual([]);
    expect(prisma.group.findMany).not.toHaveBeenCalled();
  });

  it('opts 미전달(undefined)이면 [] 반환', async () => {
    const prisma = makePrisma([]);
    const result = await resolveMentionedGroupIds(prisma, 'cls-5', {});
    expect(result).toEqual([]);
    expect(prisma.group.findMany).not.toHaveBeenCalled();
  });

  it('DB가 중복 행 반환해도 Set으로 dedup', async () => {
    const prisma = makePrisma([{ id: 'g7' }, { id: 'g7' }, { id: 'g8' }]);
    const result = await resolveMentionedGroupIds(prisma, 'cls-6', { ids: ['g7', 'g8'] });
    expect(result).toEqual(['g7', 'g8']);
  });

  it('classId가 where.classId로 전달됨', async () => {
    const prisma = makePrisma([]);
    await resolveMentionedGroupIds(prisma, 'expected-class-id', { slugs: ['x'] });
    expect(prisma.group.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ classId: 'expected-class-id' }) }),
    );
  });
});
