import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma, mockCanView, mockSend } = vi.hoisted(() => ({
  mockAuth: vi.fn(), mockPrisma: { capture: { findUnique: vi.fn() } },
  mockCanView: vi.fn(), mockSend: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/capture-access', () => ({ canViewCaptures: mockCanView }));
vi.mock('@/lib/env', () => ({ env: { oci: { namespace: 'ns', accessKey: 'ak', secretKey: 'sk', region: 'r', bucket: 'b' } } }));
vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: vi.fn(() => ({ send: mockSend })),
  GetObjectCommand: vi.fn((a) => a),
}));
import { GET } from '../route';
function ctx() { return { params: Promise.resolve({ id: 'cap-1' }) }; }

describe('GET capture image', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'm-1', role: 'ADMIN' } });
    mockPrisma.capture.findUnique.mockResolvedValue({ classId: 'c-1', fileKey: 'captures/c-1/x.jpg' });
    mockCanView.mockResolvedValue(true);
    mockSend.mockResolvedValue({ Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) } });
  });

  it('권한 있으면 200 image/jpeg', async () => {
    const res = await GET(new Request('http://x'), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/jpeg');
  });
  it('capture 없으면 404', async () => {
    mockPrisma.capture.findUnique.mockResolvedValue(null);
    expect((await GET(new Request('http://x'), ctx())).status).toBe(404);
  });
  it('권한 없으면 403', async () => {
    mockCanView.mockResolvedValue(false);
    expect((await GET(new Request('http://x'), ctx())).status).toBe(403);
  });
});
