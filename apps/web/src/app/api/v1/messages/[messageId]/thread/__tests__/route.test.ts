import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const { mockAuth, mockPrisma, mockEmitter } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    message: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), create: vi.fn() },
    enrollment: { findUnique: vi.fn(), findMany: vi.fn() },
    channelMember: { findUnique: vi.fn() },
    channel: { findUnique: vi.fn() },
    notification: { create: vi.fn() },
    $transaction: vi.fn(async (arr: unknown[]) => arr),
  },
  mockEmitter: { to: vi.fn(() => ({ emit: vi.fn() })) },
}));

vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/socket-emitter', () => ({ getEmitter: vi.fn(async () => mockEmitter) }));
vi.mock('@/lib/notification-recipients', () => ({ computeThreadReplyRecipients: vi.fn(async () => []) }));
vi.mock('@/lib/system-settings', () => ({ getMaxUploadSizeBytes: vi.fn(async () => 50 * 1024 * 1024) }));

import { GET, POST } from '../route';

function ctx() { return { params: Promise.resolve({ messageId: 'parent-1' }) }; }

describe('GET /api/v1/messages/:messageId/thread', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'USER' } });
    mockPrisma.message.findUnique.mockResolvedValue({
      id: 'parent-1', channelId: 'ch-1', threadId: null,
      content: '부모 메시지', createdAt: new Date('2026-05-23T00:00:00Z'), updatedAt: new Date('2026-05-23T00:00:00Z'),
      channel: { classId: 'c-1', isPrivate: false },
      user: { id: 'u-1', name: '작성자', avatarUrl: null },
      attachments: [],
      reactions: [],
    });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ userId: 'u-1', classId: 'c-1', role: 'STUDENT' });
    mockPrisma.message.count.mockResolvedValue(1);
    mockPrisma.enrollment.findMany.mockResolvedValue([{ userId: 'r-1', role: 'INSTRUCTOR' }]);
  });

  it('답글 DTO에 reactions·attachments·userRole 포함, 응답에 parent 포함', async () => {
    mockPrisma.message.findMany.mockResolvedValue([{
      id: 'reply-1', channelId: 'ch-1', threadId: 'parent-1',
      content: '답글', createdAt: new Date('2026-05-23T00:00:00Z'), updatedAt: new Date('2026-05-23T00:00:00Z'),
      user: { id: 'r-1', name: '강사', avatarUrl: null },
      attachments: [{ id: 'a-1', fileName: 'f.png', fileSize: 10, mimeType: 'image/png', url: '/uploads/f.png' }],
      reactions: [{ emoji: '👍', userId: 'u-2', user: { name: '학생' } }],
    }]);
    const res = await GET(new NextRequest('http://localhost/api/v1/messages/parent-1/thread'), ctx());
    expect(res.status).toBe(200);
    const json = await res.json();
    // parent DTO 포함 확인
    expect(json.parent).toBeDefined();
    expect(json.parent.id).toBe('parent-1');
    expect(json.parent.content).toBe('부모 메시지');
    // 답글 DTO 확인
    const reply = json.data[0];
    expect(reply.userRole).toBe('INSTRUCTOR');
    expect(reply.attachments).toHaveLength(1);
    expect(reply.reactions[0]).toMatchObject({ emoji: '👍', count: 1 });
  });
});

describe('POST /api/v1/messages/:messageId/thread', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', name: '나', role: 'USER' } });
    mockPrisma.message.findUnique.mockResolvedValue({ id: 'parent-1', channelId: 'ch-1', user: { name: '부모작성자' } });
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'c-1', type: 'TEXT', name: 'general', isPrivate: false, allowManagerBypass: false });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'STUDENT' });
  });

  it('attachments를 저장하고 201 반환', async () => {
    mockPrisma.message.create.mockResolvedValue({
      id: 'reply-1', channelId: 'ch-1', threadId: 'parent-1', content: '첨부답글',
      createdAt: new Date(), updatedAt: new Date(),
      user: { id: 'u-1', name: '나', avatarUrl: null },
      attachments: [{ id: 'a-1', fileName: 'f.png', fileSize: 10, mimeType: 'image/png', url: '/uploads/f.png' }],
    });
    const req = new Request('http://localhost/api/v1/messages/parent-1/thread', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '첨부답글', attachments: [{ fileName: 'f.png', fileSize: 10, mimeType: 'image/png', url: '/uploads/f.png' }] }),
    });
    const res = await POST(req, { params: Promise.resolve({ messageId: 'parent-1' }) });
    expect(res.status).toBe(201);
    const createArg = mockPrisma.message.create.mock.calls[0]![0];
    expect(createArg.data.attachments).toBeDefined();
    const json = await res.json();
    expect(json.data.attachments).toHaveLength(1);
  });
});
