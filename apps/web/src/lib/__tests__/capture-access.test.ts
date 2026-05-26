import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: { enrollment: { findUnique: vi.fn() } },
}));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
import { canViewCaptures } from '../capture-access';

describe('canViewCaptures', () => {
  beforeEach(() => vi.resetAllMocks());

  it('ADMIN은 enrollment 없이도 true', async () => {
    expect(await canViewCaptures({ id: 'u', role: 'ADMIN' }, 'c-1')).toBe(true);
  });
  it('management role enrollment이면 true', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'MANAGER' });
    expect(await canViewCaptures({ id: 'u', role: 'USER' }, 'c-1')).toBe(true);
  });
  it('STUDENT enrollment이면 false', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'STUDENT' });
    expect(await canViewCaptures({ id: 'u', role: 'USER' }, 'c-1')).toBe(false);
  });
  it('enrollment 없으면 false', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValue(null);
    expect(await canViewCaptures({ id: 'u', role: 'USER' }, 'c-1')).toBe(false);
  });
});
