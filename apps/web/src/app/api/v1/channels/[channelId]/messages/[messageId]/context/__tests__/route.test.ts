import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const { mockAuth, mockPrisma, mockCanAccess, mockIsDmParticipant, mockBuildRoleMap, mockSerializeAuthor } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    channel: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    message: { findUnique: vi.fn(), findMany: vi.fn() },
  },
  mockCanAccess: vi.fn(),
  mockIsDmParticipant: vi.fn(),
  mockBuildRoleMap: vi.fn(),
  mockSerializeAuthor: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/permissions/channel-access', () => ({ canAccessChannelContent: mockCanAccess }));
vi.mock('@/app/api/v1/dm/_lib', () => ({ isDmParticipant: mockIsDmParticipant }));
vi.mock('@/lib/message-author', () => ({ buildClassRoleMap: mockBuildRoleMap, serializeMessageAuthor: mockSerializeAuthor }));

import { GET } from '../route';

const ctx = () => ({ params: Promise.resolve({ channelId: 'ch-1', messageId: 'm-x' }) });
const req = () => new NextRequest('http://localhost/api/v1/channels/ch-1/messages/m-x/context?limit=25');

describe('GET /api/v1/channels/:channelId/messages/:messageId/context — 교차 채널 누수 가드', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'STUDENT' } });
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'cls-1', isPrivate: false, type: 'TEXT', name: 'general' });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'STUDENT' });
    mockCanAccess.mockResolvedValue(true);
  });

  it('대상 메시지가 다른 채널 소속이면 404 — 교차 채널/클래스 누수 차단', async () => {
    // messageId는 전역 고유. 라우트 channelId(ch-1)와 다른 채널(ch-other) 메시지면 노출 금지.
    mockPrisma.message.findUnique.mockResolvedValue({ createdAt: new Date('2026-06-07'), channelId: 'ch-other' });

    const res = await GET(req(), ctx());
    expect(res.status).toBe(404);
    const json = await res.json() as { error: { message: string } };
    expect(json.error.message).toBe('Message not found');
    // 가드에서 차단 → before/after 컨텍스트 쿼리까지 가지 않음
    expect(mockPrisma.message.findMany).not.toHaveBeenCalled();
  });

  it('대상 메시지가 존재하지 않으면 404', async () => {
    mockPrisma.message.findUnique.mockResolvedValue(null);

    const res = await GET(req(), ctx());
    expect(res.status).toBe(404);
    expect(mockPrisma.message.findMany).not.toHaveBeenCalled();
  });

  it('대상 메시지가 이 채널 소속이면 가드를 통과(컨텍스트 쿼리 진입)', async () => {
    // 가드 통과 검증만 — target.channelId === 라우트 channelId면 before/after 컨텍스트 쿼리로 진입.
    mockPrisma.message.findUnique.mockResolvedValue({ createdAt: new Date('2026-06-07'), channelId: 'ch-1' });
    mockPrisma.message.findMany.mockResolvedValue([]);

    await GET(req(), ctx());
    // 핵심: 가드에서 404로 막히지 않고 컨텍스트(before/after) 쿼리까지 도달
    expect(mockPrisma.message.findMany).toHaveBeenCalled();
  });

  it('컨텍스트 응답이 각 메시지의 replyTo를 직렬화한다 (화면 밖 점프 시 인용 바 유지 — H1)', async () => {
    const targetMsg = {
      id: 'm-x', channelId: 'ch-1', userId: 'u-2', content: '답장 본문',
      createdAt: new Date('2026-06-07'), updatedAt: new Date('2026-06-07'), pinnedAt: null, threadId: null,
      user: { id: 'u-2', name: 'B', globalRole: 'STUDENT', avatarUrl: null },
      attachments: [], reactions: [], _count: { replies: 0 },
      replyTo: { id: 'm-parent', content: '원문입니다', deletedAt: null, user: { name: 'A' }, _count: { attachments: 0 } },
    };
    // 1st findUnique = 가드(select createdAt/channelId), 2nd findUnique = targetMsg(include replyTo)
    mockPrisma.message.findUnique
      .mockResolvedValueOnce({ createdAt: new Date('2026-06-07'), channelId: 'ch-1' })
      .mockResolvedValueOnce(targetMsg);
    mockPrisma.message.findMany.mockResolvedValue([]); // before/after/threadSummary 전부 []
    mockBuildRoleMap.mockResolvedValue(new Map());
    mockSerializeAuthor.mockReturnValue({ userId: 'u-2', userName: 'B', userRole: 'STUDENT', userAvatarUrl: null });

    const res = await GET(req(), ctx());
    const json = await res.json() as { data: { id: string; replyTo: unknown }[] };
    const m = json.data.find((d) => d.id === 'm-x');
    expect(m?.replyTo).toEqual({ id: 'm-parent', userName: 'A', preview: '원문입니다', hasAttachment: false, isDeleted: false });
  });
});
