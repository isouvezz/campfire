import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: { channel: { findFirst: vi.fn(), create: vi.fn() } },
}));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
import { getOrCreateLectureChannel } from '../lecture-chat-channel';

beforeEach(() => { vi.clearAllMocks(); });

describe('getOrCreateLectureChannel', () => {
  it('기존 LECTURE 채널이 있으면 그 id 반환(생성 안 함)', async () => {
    mockPrisma.channel.findFirst.mockResolvedValue({ id: 'ch-lec' });
    const id = await getOrCreateLectureChannel('class-1');
    expect(id).toBe('ch-lec');
    expect(mockPrisma.channel.create).not.toHaveBeenCalled();
  });
  it('없으면 생성 후 id 반환', async () => {
    mockPrisma.channel.findFirst.mockResolvedValueOnce(null);
    mockPrisma.channel.create.mockResolvedValue({ id: 'ch-new' });
    const id = await getOrCreateLectureChannel('class-1');
    expect(mockPrisma.channel.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ classId: 'class-1', type: 'LECTURE', isPrivate: false }) }),
    );
    expect(id).toBe('ch-new');
  });
  it('생성 레이스(유니크 위반 P2002) 시 재조회해 기존 id 반환', async () => {
    mockPrisma.channel.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'ch-race' });
    mockPrisma.channel.create.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
    const id = await getOrCreateLectureChannel('class-1');
    expect(id).toBe('ch-race');
  });
});
