import { describe, it, expect, beforeEach, vi } from 'vitest';

// prisma 모킹(hoisted) — push/index.test.ts 패턴.
const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    userBlock: { findUnique: vi.fn() },
  },
}));
vi.mock('./prisma.js', () => ({ prisma: prismaMock }));

import { isBlockedBy } from './blocks.js';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('isBlockedBy', () => {
  it('findUnique 결과가 있으면 true + 복합키로 조회', async () => {
    prismaMock.userBlock.findUnique.mockResolvedValue({ id: 'b1' });
    expect(await isBlockedBy('recipient', 'sender')).toBe(true);
    expect(prismaMock.userBlock.findUnique).toHaveBeenCalledWith({
      where: { blockerId_blockedId: { blockerId: 'recipient', blockedId: 'sender' } },
    });
  });

  it('findUnique 결과가 null이면 false', async () => {
    prismaMock.userBlock.findUnique.mockResolvedValue(null);
    expect(await isBlockedBy('recipient', 'sender')).toBe(false);
  });

  it('빈 recipientId면 조회 없이 false', async () => {
    expect(await isBlockedBy('', 'sender')).toBe(false);
    expect(prismaMock.userBlock.findUnique).not.toHaveBeenCalled();
  });

  it('빈 senderId면 조회 없이 false', async () => {
    expect(await isBlockedBy('recipient', '')).toBe(false);
    expect(prismaMock.userBlock.findUnique).not.toHaveBeenCalled();
  });
});
