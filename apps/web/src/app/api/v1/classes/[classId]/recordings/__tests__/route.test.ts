import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma, mockCanView } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: { recording: { findMany: vi.fn() } },
  mockCanView: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/recording-access', () => ({ canViewRecordings: mockCanView }));
import { GET } from '../route';

function ctx() { return { params: Promise.resolve({ classId: 'c-1' }) }; }

describe('GET class recordings', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'm-1', role: 'USER' } });
    mockCanView.mockResolvedValue(true);
    mockPrisma.recording.findMany.mockResolvedValue([
      {
        id: 'r-1', startedAt: new Date('2026-05-28T05:00:00Z'), endedAt: new Date('2026-05-28T06:00:00Z'),
        durationMs: 3600000, status: 'COMPLETED', fileKey: 'recordings/c-1/x.mp4', fileSize: BigInt(123), errorReason: null,
      },
      {
        id: 'r-2', startedAt: new Date('2026-05-28T04:00:00Z'), endedAt: null,
        durationMs: null, status: 'ACTIVE', fileKey: null, fileSize: null, errorReason: null,
      },
    ]);
  });

  it('미인증이면 401', async () => {
    mockAuth.mockResolvedValue(null);
    expect((await GET(new Request('http://x'), ctx())).status).toBe(401);
  });

  it('권한 없으면 403', async () => {
    mockCanView.mockResolvedValue(false);
    expect((await GET(new Request('http://x'), ctx())).status).toBe(403);
  });

  it('해당 classId로만 조회', async () => {
    await GET(new Request('http://x'), ctx());
    expect(mockPrisma.recording.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { classId: 'c-1' } }),
    );
  });

  it('playable 계산 + fileKey 미노출', async () => {
    const res = await GET(new Request('http://x'), ctx());
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data.recordings[0]).toMatchObject({ id: 'r-1', status: 'COMPLETED', playable: true, fileSize: '123' });
    expect(json.data.recordings[0]).not.toHaveProperty('fileKey');
    expect(json.data.recordings[1]).toMatchObject({ id: 'r-2', status: 'ACTIVE', playable: false });
  });
});
