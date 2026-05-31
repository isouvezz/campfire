import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma, mockEmitter } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    enrollment: { findUnique: vi.fn(), findMany: vi.fn() },
    class: { update: vi.fn() },
  },
  mockEmitter: { to: vi.fn(() => ({ emit: vi.fn() })) },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/socket-emitter', () => ({ getEmitter: () => Promise.resolve(mockEmitter) }));
import { PATCH } from '../route';

const params = Promise.resolve({ classId: 'c1' });
function req(body: unknown): Request {
  return new Request('http://x', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

describe('PATCH settings — 캡쳐 스케줄 검증', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'admin', role: 'ADMIN' } });
    mockPrisma.enrollment.findMany.mockResolvedValue([]);
    mockPrisma.class.update.mockResolvedValue({
      id: 'c1', name: 'n', description: null, isArchived: false,
      brandingMode: 'inherit', brandingText: null, brandingImage: null, homepageUrl: null,
      cameraCaptureEnabled: true,
      cameraCaptureSchedule: [{ days: [1], start: '09:00', end: '18:00' }],
      cameraCaptureExcludeHolidays: true,
      cameraCaptureManualHolidays: ['2026-06-15'],
      recordingSchedule: [],
      createdAt: new Date(), updatedAt: new Date(),
    });
  });

  it('정상 스케줄 저장 + 응답에 필드 포함', async () => {
    const res = await PATCH(req({
      cameraCaptureSchedule: [{ days: [1], start: '09:00', end: '18:00' }],
      cameraCaptureExcludeHolidays: true,
      cameraCaptureManualHolidays: ['2026-06-15'],
    }), { params });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.class.cameraCaptureSchedule).toEqual([{ days: [1], start: '09:00', end: '18:00' }]);
    expect(json.data.class.cameraCaptureExcludeHolidays).toBe(true);
    expect(mockPrisma.class.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ cameraCaptureExcludeHolidays: true }) }),
    );
  });

  it('잘못된 시각 스케줄은 400', async () => {
    const res = await PATCH(req({ cameraCaptureSchedule: [{ days: [1], start: '25:00', end: '26:00' }] }), { params });
    expect(res.status).toBe(400);
    expect(mockPrisma.class.update).not.toHaveBeenCalled();
  });

  it('잘못된 제외일 형식은 400', async () => {
    const res = await PATCH(req({ cameraCaptureManualHolidays: ['2026/06/15'] }), { params });
    expect(res.status).toBe(400);
  });

  it('recordingSchedule 정상 저장 + 응답 포함', async () => {
    mockPrisma.class.update.mockResolvedValue({
      id: 'c1', name: 'n', description: null, isArchived: false,
      brandingMode: 'inherit', brandingText: null, brandingImage: null, homepageUrl: null,
      cameraCaptureEnabled: false, cameraCaptureSchedule: [], cameraCaptureExcludeHolidays: false, cameraCaptureManualHolidays: [],
      recordingSchedule: [{ days: [4], start: '10:00', end: '13:00' }],
      createdAt: new Date(), updatedAt: new Date(),
    });
    const res = await PATCH(req({ recordingSchedule: [{ days: [4], start: '10:00', end: '13:00' }] }), { params });
    expect(res.status).toBe(200);
    expect((await res.json()).data.class.recordingSchedule).toEqual([{ days: [4], start: '10:00', end: '13:00' }]);
    expect(mockPrisma.class.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ recordingSchedule: [{ days: [4], start: '10:00', end: '13:00' }] }) }),
    );
  });

  it('잘못된 recordingSchedule은 400', async () => {
    const res = await PATCH(req({ recordingSchedule: [{ days: [9], start: '99:99', end: '00:00' }] }), { params });
    expect(res.status).toBe(400);
  });
});
