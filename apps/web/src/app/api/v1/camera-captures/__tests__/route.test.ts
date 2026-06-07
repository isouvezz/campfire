import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Prisma } from '@prisma/client';
const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    enrollment: { findUnique: vi.fn() },
    class: { findUnique: vi.fn() },
    capture: { findUnique: vi.fn(), create: vi.fn() },
  },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/env', () => ({ env: { oci: { namespace: 'ns', accessKey: 'ak', secretKey: 'sk', region: 'r', bucket: 'b' } } }));
vi.mock('@aws-sdk/client-s3', () => ({ S3Client: vi.fn(() => ({ send: vi.fn() })), PutObjectCommand: vi.fn((a) => a) }));
import { POST } from '../route';

function form(extra: Record<string, string> = {}): FormData {
  const fd = new FormData();
  fd.append('jobId', 'cap-202605281400');
  fd.append('classId', 'class1');
  fd.append('image', new File([new Uint8Array([1, 2, 3])], 'x.jpg', { type: 'image/jpeg' }));
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  return fd;
}
function req(fd: FormData): Request { return new Request('http://x', { method: 'POST', body: fd }); }

describe('POST camera-captures faceConfidence/faceBox 저장', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-28T05:00:00Z')); // Thu 14:00 KST
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u1' } });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ userId: 'u1' });
    mockPrisma.class.findUnique.mockResolvedValue({
      cameraCaptureEnabled: true,
      cameraCaptureSchedule: [{ days: [4], start: '09:00', end: '18:00' }],
      cameraCaptureExcludeHolidays: false,
      cameraCaptureManualHolidays: [],
    });
    mockPrisma.capture.findUnique.mockResolvedValue(null);
    mockPrisma.capture.create.mockResolvedValue({ id: 'cap1' });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('faceConfidence·faceBox를 create에 저장', async () => {
    await POST(req(form({ faceConfidence: '0.87', faceBox: '{"x":0.1,"y":0.2,"w":0.3,"h":0.4}' })));
    expect(mockPrisma.capture.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ faceConfidence: 0.87, faceBox: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } }) }),
    );
  });

  it('형식 불량 faceBox는 null로 저장(요청은 성공)', async () => {
    const res = await POST(req(form({ faceConfidence: 'abc', faceBox: 'not-json' })));
    expect(res.status).toBe(201);
    const arg = mockPrisma.capture.create.mock.calls[0]![0];
    expect(arg.data.faceConfidence).toBeNull();
    expect(arg.data.faceBox).toBe(Prisma.JsonNull);
  });

  it('face 필드 미첨부 시 null', async () => {
    await POST(req(form()));
    const arg = mockPrisma.capture.create.mock.calls[0]![0];
    expect(arg.data.faceConfidence).toBeNull();
    expect(arg.data.faceBox).toBe(Prisma.JsonNull);
  });

  it('클래스가 카메라 캡쳐 비활성이면 403 CAPTURE_DISABLED', async () => {
    mockPrisma.class.findUnique.mockResolvedValue({ cameraCaptureEnabled: false, cameraCaptureSchedule: [], cameraCaptureExcludeHolidays: false, cameraCaptureManualHolidays: [] });
    const res = await POST(req(form()));
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('CAPTURE_DISABLED');
    expect(mockPrisma.capture.create).not.toHaveBeenCalled();
  });

  it('스케줄 창 밖이면 403 CAPTURE_DISABLED (job 시각 기준)', async () => {
    // M4: 검증은 업로드 시각이 아니라 jobId 시각 기준. job이 금요일(규칙 days=[목])이라 창 밖.
    const fd = new FormData();
    fd.append('jobId', 'cap-202605290800'); // 2026-05-29 = 금 08:00 KST
    fd.append('classId', 'class1');
    fd.append('image', new File([new Uint8Array([1, 2, 3])], 'x.jpg', { type: 'image/jpeg' }));
    const res = await POST(req(fd));
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('CAPTURE_DISABLED');
    expect(mockPrisma.capture.create).not.toHaveBeenCalled();
  });

  it('M4: 업로드 시각이 창을 넘겨도 job 시각이 창 안이면 201', async () => {
    // 규칙 목 09:00~18:00. job=목 17:50(창 안), 업로드(now)=목 18:01(창 밖) — job 기준이라 통과.
    vi.setSystemTime(new Date('2026-05-28T09:01:00Z')); // 목 18:01 KST
    const fd = new FormData();
    fd.append('jobId', 'cap-202605281750'); // 목 17:50 KST (창 안)
    fd.append('classId', 'class1');
    fd.append('image', new File([new Uint8Array([1, 2, 3])], 'x.jpg', { type: 'image/jpeg' }));
    const res = await POST(req(fd));
    expect(res.status).toBe(201);
    expect(mockPrisma.capture.create).toHaveBeenCalled();
  });
});
