import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma, mockCanView, mockGetUrl } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: { recording: { findUnique: vi.fn() } },
  mockCanView: vi.fn(),
  mockGetUrl: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/recording-access', () => ({ canViewRecordings: mockCanView }));
vi.mock('@/lib/recording-download', () => ({ getRecordingDownloadUrl: mockGetUrl }));
import { GET } from '../route';

function ctx() { return { params: Promise.resolve({ classId: 'c-1', id: 'r-1' }) }; }

describe('GET recording download', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'm-1', role: 'USER' } });
    mockCanView.mockResolvedValue(true);
    mockGetUrl.mockResolvedValue('https://signed.example/x.mp4');
    mockPrisma.recording.findUnique.mockResolvedValue({
      id: 'r-1', classId: 'c-1', status: 'COMPLETED', fileKey: 'recordings/c-1/x.mp4',
    });
  });

  it('권한 없으면 403', async () => {
    mockCanView.mockResolvedValue(false);
    expect((await GET(new Request('http://x'), ctx())).status).toBe(403);
  });

  it('다른 클래스 녹화면 404', async () => {
    mockPrisma.recording.findUnique.mockResolvedValue({ id: 'r-1', classId: 'OTHER', status: 'COMPLETED', fileKey: 'k' });
    expect((await GET(new Request('http://x'), ctx())).status).toBe(404);
  });

  it('없으면 404', async () => {
    mockPrisma.recording.findUnique.mockResolvedValue(null);
    expect((await GET(new Request('http://x'), ctx())).status).toBe(404);
  });

  it('재생 불가 상태면 409', async () => {
    mockPrisma.recording.findUnique.mockResolvedValue({ id: 'r-1', classId: 'c-1', status: 'ACTIVE', fileKey: null });
    expect((await GET(new Request('http://x'), ctx())).status).toBe(409);
  });

  it('정상이면 presigned url 반환', async () => {
    const res = await GET(new Request('http://x'), ctx());
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data.url).toBe('https://signed.example/x.mp4');
    expect(mockGetUrl).toHaveBeenCalledWith('recordings/c-1/x.mp4');
  });

  it('presign 발급 실패 시 502', async () => {
    mockGetUrl.mockRejectedValue(new Error('OCI down'));
    expect((await GET(new Request('http://x'), ctx())).status).toBe(502);
  });
});
