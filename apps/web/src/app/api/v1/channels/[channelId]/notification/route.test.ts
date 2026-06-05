import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma, mockCanAccess } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    channel: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    channelNotificationSetting: { upsert: vi.fn(), deleteMany: vi.fn() },
  },
  mockCanAccess: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/permissions/channel-access', () => ({ canAccessChannelContent: mockCanAccess }));

import { PUT } from './route';

const ctx = { params: Promise.resolve({ channelId: 'ch1' }) };
const req = (body: unknown) =>
  new Request('http://localhost/api/v1/channels/ch1/notification', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('PUT channel notification level', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u1', role: 'USER' } });
    mockPrisma.channel.findUnique.mockResolvedValue({ id: 'ch1', classId: 'c1' });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ id: 'e1' });
    mockCanAccess.mockResolvedValue(true);
  });

  it('403 비공개 채널 비멤버 (접근권 없음) — ALL 누출 방지', async () => {
    mockCanAccess.mockResolvedValue(false);
    expect((await PUT(req({ level: 'ALL' }), ctx)).status).toBe(403);
    expect(mockPrisma.channelNotificationSetting.upsert).not.toHaveBeenCalled();
  });

  it('401 미인증', async () => {
    mockAuth.mockResolvedValue(null);
    expect((await PUT(req({ level: 'NONE' }), ctx)).status).toBe(401);
  });

  it('400 잘못된 level', async () => {
    expect((await PUT(req({ level: 'INVALID' }), ctx)).status).toBe(400);
  });

  it('403 미수강', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValue(null);
    expect((await PUT(req({ level: 'NONE' }), ctx)).status).toBe(403);
  });

  it('NONE → upsert 호출', async () => {
    const res = await PUT(req({ level: 'NONE' }), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { level: 'NONE' } });
    expect(mockPrisma.channelNotificationSetting.upsert).toHaveBeenCalledOnce();
    expect(mockPrisma.channelNotificationSetting.deleteMany).not.toHaveBeenCalled();
  });

  it('MENTIONS(기본) → 행 삭제', async () => {
    const res = await PUT(req({ level: 'MENTIONS' }), ctx);
    expect(res.status).toBe(200);
    expect(mockPrisma.channelNotificationSetting.deleteMany).toHaveBeenCalledOnce();
    expect(mockPrisma.channelNotificationSetting.upsert).not.toHaveBeenCalled();
  });

  it('DM 참가자는 enrollment 없이도 설정 가능 (크로스클래스 DM)', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue({ id: 'ch1', classId: 'c1', type: 'DM', name: 'dm:u1:u2' });
    mockPrisma.enrollment.findUnique.mockResolvedValue(null); // 다른 클래스라 미수강
    const res = await PUT(req({ level: 'NONE' }), ctx);
    expect(res.status).toBe(200);
    expect(mockPrisma.channelNotificationSetting.upsert).toHaveBeenCalledOnce();
  });

  it('DM 비참가자는 403', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue({ id: 'ch1', classId: 'c1', type: 'DM', name: 'dm:u8:u9' });
    expect((await PUT(req({ level: 'NONE' }), ctx)).status).toBe(403);
  });

  it('ALL → upsert 호출', async () => {
    const res = await PUT(req({ level: 'ALL' }), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { level: 'ALL' } });
    expect(mockPrisma.channelNotificationSetting.upsert).toHaveBeenCalledOnce();
    expect(mockPrisma.channelNotificationSetting.deleteMany).not.toHaveBeenCalled();
  });
});
