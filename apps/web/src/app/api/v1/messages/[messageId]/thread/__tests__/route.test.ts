import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const {
  mockAuth, mockPrisma, mockEmitter, mockFanout, mockEmitMentionPush, mockRecipients, mockParse, mockResolve,
} = vi.hoisted(() => ({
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
  mockFanout: {
    fanoutGroupMentions: vi.fn(),
    fanoutUserMentions: vi.fn(),
    fanoutAllMentions: vi.fn(),
  },
  mockEmitMentionPush: vi.fn(),
  mockRecipients: {
    computeThreadReplyRecipients: vi.fn(),
    computeRootMentionFollowers: vi.fn(),
  },
  mockParse: vi.fn(),
  mockResolve: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/socket-emitter', () => ({ getEmitter: vi.fn(async () => mockEmitter), emitMentionPush: mockEmitMentionPush }));
vi.mock('@/lib/mention-fanout', () => mockFanout);
vi.mock('@/lib/notification-recipients', () => mockRecipients);
vi.mock('@/lib/system-settings', () => ({ getMaxUploadSizeBytes: vi.fn(async () => 50 * 1024 * 1024) }));
vi.mock('@campfire/shared', async (orig) => ({
  ...(await orig() as object),
  parseContentMentions: mockParse,
  resolveMentionedGroupIds: mockResolve,
}));

import { GET, POST } from '../route';

function ctx() { return { params: Promise.resolve({ messageId: 'parent-1' }) }; }

function resetMentionMocks() {
  mockParse.mockReturnValue({ groupSlugs: [], groupIds: [], mentionsEveryone: false });
  mockResolve.mockResolvedValue([]);
  mockEmitMentionPush.mockResolvedValue(undefined);
  mockFanout.fanoutGroupMentions.mockResolvedValue([]);
  mockFanout.fanoutUserMentions.mockResolvedValue([]);
  mockFanout.fanoutAllMentions.mockResolvedValue([]);
  mockRecipients.computeThreadReplyRecipients.mockResolvedValue([]);
  mockRecipients.computeRootMentionFollowers.mockResolvedValue([]);
}

describe('GET /api/v1/messages/:messageId/thread', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resetMentionMocks();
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
    expect(json.parent).toBeDefined();
    expect(json.parent.id).toBe('parent-1');
    expect(json.parent.content).toBe('부모 메시지');
    const reply = json.data[0];
    expect(reply.userRole).toBe('INSTRUCTOR');
    expect(reply.attachments).toHaveLength(1);
    expect(reply.reactions[0]).toMatchObject({ emoji: '👍', count: 1 });
  });
});

describe('POST /api/v1/messages/:messageId/thread', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resetMentionMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', name: '나', role: 'USER' } });
    mockPrisma.message.findUnique.mockResolvedValue({ id: 'parent-1', channelId: 'ch-1', mentions: null, user: { name: '부모작성자' } });
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'c-1', type: 'TEXT', name: 'general', isPrivate: false, allowManagerBypass: false });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'STUDENT' });
    mockPrisma.message.create.mockResolvedValue({
      id: 'reply-1', channelId: 'ch-1', threadId: 'parent-1', content: '답글',
      createdAt: new Date(), updatedAt: new Date(),
      user: { id: 'u-1', name: '나', avatarUrl: null },
      attachments: [],
    });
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
    const res = await POST(req, ctx());
    expect(res.status).toBe(201);
    const createArg = mockPrisma.message.create.mock.calls[0]![0];
    expect(createArg.data.attachments).toBeDefined();
  });

  it('케이스2: 답글에 @user 멘션 → mentions 저장 + USER_MENTION fanout + 멘션 대상만 푸시(skipAllSubscribers)', async () => {
    mockFanout.fanoutUserMentions.mockResolvedValue(['u-2']);
    const req = new Request('http://localhost/api/v1/messages/parent-1/thread', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '[@철수](mention:u-2) 봐줘', mentionedUserIds: ['u-2'] }),
    });
    const res = await POST(req, ctx());
    expect(res.status).toBe(201);

    // mentions JSON 저장
    const createArg = mockPrisma.message.create.mock.calls[0]![0];
    expect(createArg.data.mentions).toEqual([{ type: 'user', userId: 'u-2' }]);

    // fanout + 푸시는 비동기(fire-and-forget) — 완료 대기
    await vi.waitFor(() => expect(mockEmitMentionPush).toHaveBeenCalled());
    expect(mockFanout.fanoutUserMentions).toHaveBeenCalledWith(
      expect.objectContaining({ messageId: 'reply-1', channelId: 'ch-1', senderId: 'u-1' }),
      ['u-2'],
    );
    const pushArg = mockEmitMentionPush.mock.calls[0]![0];
    expect(pushArg).toMatchObject({ skipAllSubscribers: true, mentionRecipientIds: ['u-2'] });
  });

  it('케이스1: root 멘션 팔로워가 THREAD_REPLY 수신자로 union되고, 멘션 받은 사람은 중복 제거', async () => {
    mockRecipients.computeRootMentionFollowers.mockResolvedValue(['follower-1', 'u-2']);
    mockRecipients.computeThreadReplyRecipients.mockResolvedValue(['author', 'follower-1', 'u-2']);
    mockFanout.fanoutUserMentions.mockResolvedValue(['u-2']); // u-2는 이번 답글로 멘션 알림 받음
    mockPrisma.notification.create.mockImplementation((arg: { data: { userId: string } }) => ({ id: `n-${arg.data.userId}`, userId: arg.data.userId }));

    const req = new Request('http://localhost/api/v1/messages/parent-1/thread', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '[@철수](mention:u-2) 답글', mentionedUserIds: ['u-2'] }),
    });
    const res = await POST(req, ctx());
    expect(res.status).toBe(201);

    await vi.waitFor(() => expect(mockPrisma.notification.create).toHaveBeenCalled());
    // computeThreadReplyRecipients에 root 팔로워가 extraCandidateIds로 전달됨
    expect(mockRecipients.computeThreadReplyRecipients).toHaveBeenCalledWith(
      'parent-1', 'u-1', 'ch-1', ['follower-1', 'u-2'],
    );
    // THREAD_REPLY는 멘션 받은 u-2 제외하고 author·follower-1에게만 생성
    const notifiedUserIds = mockPrisma.notification.create.mock.calls.map((c) => (c[0] as { data: { userId: string } }).data.userId);
    expect(notifiedUserIds.sort()).toEqual(['author', 'follower-1']);
  });

  it('LECTURE 채널도 일반 채널처럼 멘션 fanout·푸시 동작(강의 채널 사이드바 노출)', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'c-1', type: 'LECTURE', name: '강의', isPrivate: false, allowManagerBypass: false });
    mockFanout.fanoutUserMentions.mockResolvedValue(['u-2']);
    const req = new Request('http://localhost/api/v1/messages/parent-1/thread', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '[@철수](mention:u-2) 답글', mentionedUserIds: ['u-2'] }),
    });
    const res = await POST(req, ctx());
    expect(res.status).toBe(201);
    await vi.waitFor(() => expect(mockFanout.fanoutUserMentions).toHaveBeenCalled());
    expect(mockFanout.fanoutUserMentions).toHaveBeenCalledWith(expect.anything(), ['u-2']);
    expect(mockEmitMentionPush).toHaveBeenCalled();
  });
});
