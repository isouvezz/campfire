import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    channel: { findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    enrollment: { findUnique: vi.fn(), findMany: vi.fn() },
    channelCategory: { findUnique: vi.fn() },
    channelMember: { deleteMany: vi.fn() },
    voiceParticipant: { deleteMany: vi.fn() },
    reaction: { deleteMany: vi.fn() },
    attachment: { deleteMany: vi.fn() },
    channelReadState: { deleteMany: vi.fn() },
    message: { deleteMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock('@campfire/shared', async () => {
  const actual = await vi.importActual<typeof import('@campfire/shared')>('@campfire/shared');
  return { ...actual, isManagementRole: vi.fn(() => true) };
});
vi.mock('@/lib/permissions/channel-access', () => ({
  canManageChannelMeta: vi.fn(() => Promise.resolve(true)),
}));
vi.mock('@/lib/socket-emitter', () => ({
  emitChannelAccessChanged: vi.fn(() => Promise.resolve()),
}));

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { PATCH, DELETE } from './route';

const ctx = { params: Promise.resolve({ channelId: 'ch-1' }) };

function makeReq(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/v1/channels/ch-1', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const baseChannel = { id: 'ch-1', classId: 'cls-1', name: 'Channel', type: 'TEXT', position: 0, isPrivate: false, description: null, createdAt: new Date(), allowManagerBypass: false };

describe('PATCH /api/v1/channels/[channelId]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('401 when not authenticated', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await PATCH(makeReq({ name: 'X' }), ctx);
    expect(res.status).toBe(401);
  });

  it('404 when channel not found', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1', role: 'USER' } } as never);
    vi.mocked(prisma.channel.findUnique).mockResolvedValue(null);
    const res = await PATCH(makeReq({ name: 'X' }), ctx);
    expect(res.status).toBe(404);
  });

  it('403 when DM channel', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1', role: 'USER' } } as never);
    vi.mocked(prisma.channel.findUnique).mockResolvedValue({ ...baseChannel, type: 'DM' } as never);
    const res = await PATCH(makeReq({ name: 'X' }), ctx);
    expect(res.status).toBe(403);
  });

  it('updates name successfully', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1', role: 'USER' } } as never);
    vi.mocked(prisma.channel.findUnique).mockResolvedValue(baseChannel as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(prisma.channel.update).mockResolvedValue({ ...baseChannel, name: 'New' } as never);

    const res = await PATCH(makeReq({ name: 'New' }), ctx);
    expect(res.status).toBe(200);
  });

  it('400 when nothing to update', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1', role: 'USER' } } as never);
    vi.mocked(prisma.channel.findUnique).mockResolvedValue(baseChannel as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);

    const res = await PATCH(makeReq({}), ctx);
    expect(res.status).toBe(400);
  });

  // --- categoryId tests ---

  it('updates categoryId to existing category in same class', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(prisma.channel.findUnique).mockResolvedValue(baseChannel as never);
    vi.mocked(prisma.channelCategory.findUnique).mockResolvedValue({ classId: 'cls-1' } as never);
    vi.mocked(prisma.channel.update).mockResolvedValue({ ...baseChannel, categoryId: 'cat-1' } as never);

    const res = await PATCH(makeReq({ categoryId: 'cat-1' }), ctx);
    expect(res.status).toBe(200);
  });

  it('updates categoryId to null', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(prisma.channel.findUnique).mockResolvedValue(baseChannel as never);
    vi.mocked(prisma.channel.update).mockResolvedValue({ ...baseChannel, categoryId: null } as never);

    const res = await PATCH(makeReq({ categoryId: null }), ctx);
    expect(res.status).toBe(200);
  });

  it('returns 400 when categoryId belongs to different class', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(prisma.channel.findUnique).mockResolvedValue(baseChannel as never);
    vi.mocked(prisma.channelCategory.findUnique).mockResolvedValue({ classId: 'cls-2' } as never);

    const res = await PATCH(makeReq({ categoryId: 'cat-other' }), ctx);
    expect(res.status).toBe(400);
  });
});

describe('DELETE /api/v1/channels/[channelId]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.$transaction).mockResolvedValue([] as never);
  });

  it('401 when not authenticated', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const req = new NextRequest('http://localhost/api/v1/channels/ch-1', { method: 'DELETE' });
    const res = await DELETE(req, ctx);
    expect(res.status).toBe(401);
  });

  it('404 when channel not found', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1', role: 'USER' } } as never);
    vi.mocked(prisma.channel.findUnique).mockResolvedValue(null);
    const req = new NextRequest('http://localhost/api/v1/channels/ch-1', { method: 'DELETE' });
    const res = await DELETE(req, ctx);
    expect(res.status).toBe(404);
  });

  it('403 when trying to delete DM channel', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1', role: 'USER' } } as never);
    vi.mocked(prisma.channel.findUnique).mockResolvedValue({ ...baseChannel, type: 'DM' } as never);
    const req = new NextRequest('http://localhost/api/v1/channels/ch-1', { method: 'DELETE' });
    const res = await DELETE(req, ctx);
    expect(res.status).toBe(403);
  });

  it('deletes channel successfully as ADMIN', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.channel.findUnique).mockResolvedValue(baseChannel as never);
    vi.mocked(prisma.channelMember.deleteMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.voiceParticipant.deleteMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.reaction.deleteMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.attachment.deleteMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.channelReadState.deleteMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.message.deleteMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.channel.delete).mockResolvedValue(baseChannel as never);
    vi.mocked(prisma.$transaction).mockImplementation(async (ops: unknown) => {
      if (Array.isArray(ops)) return Promise.all(ops);
      return (ops as () => Promise<unknown>)();
    });
    const req = new NextRequest('http://localhost/api/v1/channels/ch-1', { method: 'DELETE' });
    const res = await DELETE(req, ctx);
    expect(res.status).toBe(200);
  });

  it('공지(ANNOUNCEMENT) 채널도 관리권한자가 삭제할 수 있다', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1', role: 'USER' } } as never);
    vi.mocked(prisma.channel.findUnique).mockResolvedValue({ ...baseChannel, type: 'ANNOUNCEMENT' } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(prisma.channelMember.deleteMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.voiceParticipant.deleteMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.reaction.deleteMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.attachment.deleteMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.channelReadState.deleteMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.message.deleteMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.channel.delete).mockResolvedValue({ ...baseChannel, type: 'ANNOUNCEMENT' } as never);
    vi.mocked(prisma.$transaction).mockImplementation(async (ops: unknown) => {
      if (Array.isArray(ops)) return Promise.all(ops);
      return (ops as () => Promise<unknown>)();
    });
    const req = new NextRequest('http://localhost/api/v1/channels/ch-1', { method: 'DELETE' });
    const res = await DELETE(req, ctx);
    expect(res.status).toBe(200);
  });
});
