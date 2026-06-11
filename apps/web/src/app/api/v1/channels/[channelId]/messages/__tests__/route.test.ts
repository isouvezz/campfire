import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const {
  mockAuth, mockPrisma, mockCanAccess, mockIsDmParticipant,
  mockGetEmitter, mockEmitMentionPush, mockFanoutGroup, mockFanoutUser, mockFanoutAll,
  mockBuildRoleMap, mockSerializeAuthor, mockGetBlocked, mockMaxUpload,
} = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    channel: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn(), findMany: vi.fn() },
    message: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    userBlock: { findMany: vi.fn() },
  },
  mockCanAccess: vi.fn(),
  mockIsDmParticipant: vi.fn(),
  mockGetEmitter: vi.fn(),
  mockEmitMentionPush: vi.fn(),
  mockFanoutGroup: vi.fn(),
  mockFanoutUser: vi.fn(),
  mockFanoutAll: vi.fn(),
  mockBuildRoleMap: vi.fn(),
  mockSerializeAuthor: vi.fn(),
  mockGetBlocked: vi.fn(),
  mockMaxUpload: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/permissions/channel-access', () => ({ canAccessChannelContent: mockCanAccess }));
vi.mock('@/app/api/v1/dm/_lib', () => ({ isDmParticipant: mockIsDmParticipant, parseDmOtherUserId: () => null }));
vi.mock('@/lib/socket-emitter', () => ({ getEmitter: mockGetEmitter, emitMentionPush: mockEmitMentionPush }));
vi.mock('@/lib/mention-fanout', () => ({
  fanoutGroupMentions: mockFanoutGroup,
  fanoutUserMentions: mockFanoutUser,
  fanoutAllMentions: mockFanoutAll,
}));
vi.mock('@/lib/message-author', () => ({ buildClassRoleMap: mockBuildRoleMap, serializeMessageAuthor: mockSerializeAuthor }));
vi.mock('@/lib/blocks', () => ({ getBlockedUserIds: mockGetBlocked }));
vi.mock('@/lib/system-settings', () => ({ getMaxUploadSizeBytes: mockMaxUpload }));
vi.mock('@/lib/attachment-url', () => ({ isAllowedAttachmentUrl: () => true }));
vi.mock('@/lib/moderation/notify-profanity', () => ({ notifyProfanity: vi.fn() }));

import { GET, POST, DELETE } from '../route';
function ctx() { return { params: Promise.resolve({ channelId: 'ch-1' }) }; }
function delReq() { return new NextRequest('http://localhost/api/v1/channels/ch-1/messages', { method: 'DELETE' }); }
function req() { return new NextRequest('http://localhost/api/v1/channels/ch-1/messages?limit=50'); }
function postReq(body: Record<string, unknown>) {
  return new Request('http://localhost/api/v1/channels/ch-1/messages', {
    method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' },
  });
}

describe('GET /api/v1/channels/:channelId/messages — DM 접근', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'STUDENT' } });
    mockCanAccess.mockResolvedValue(true);
    mockPrisma.message.findMany.mockResolvedValue([]); // 빈 목록 → 이후 추가 쿼리 없이 200
    mockPrisma.enrollment.findMany.mockResolvedValue([]);
    mockPrisma.userBlock.findMany.mockResolvedValue([]);
    mockGetBlocked.mockResolvedValue([]);
    mockBuildRoleMap.mockResolvedValue(new Map());
  });

  it('DM 참가자는 채널 classId에 enrollment가 없어도 접근 가능(핵심 수정)', async () => {
    // DM 채널의 classId(cls-other)에 u-1은 미등록 — 과거엔 여기서 403 "Not enrolled"였음.
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'cls-other', isPrivate: true, type: 'DM', name: 'dm:u-1:u-2' });
    mockIsDmParticipant.mockReturnValue(true);
    mockPrisma.enrollment.findUnique.mockResolvedValue(null); // 미등록

    const res = await GET(req(), ctx());
    expect(res.status).toBe(200);
    // DM 경로는 enrollment 게이트를 타지 않아야 한다.
    expect(mockPrisma.enrollment.findUnique).not.toHaveBeenCalled();
    expect(mockIsDmParticipant).toHaveBeenCalledWith('dm:u-1:u-2', 'u-1');
  });

  it('DM 비참가자는 403', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'cls-other', isPrivate: true, type: 'DM', name: 'dm:u-2:u-3' });
    mockIsDmParticipant.mockReturnValue(false);

    const res = await GET(req(), ctx());
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error.message).toBe('Not a participant');
  });

  it('일반 채널은 여전히 enrollment 필요 — 미등록 시 403(회귀 가드)', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'cls-1', isPrivate: false, type: 'TEXT', name: 'general' });
    mockPrisma.enrollment.findUnique.mockResolvedValue(null);

    const res = await GET(req(), ctx());
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error.message).toBe('Not enrolled');
    expect(mockIsDmParticipant).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/channels/:channelId/messages — 답장(replyToId)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'STUDENT' } });
    mockCanAccess.mockResolvedValue(true);
    mockMaxUpload.mockResolvedValue(10_000_000);
    mockGetBlocked.mockResolvedValue([]);
    mockGetEmitter.mockResolvedValue({ to: () => ({ emit: vi.fn() }) });
    mockEmitMentionPush.mockResolvedValue(undefined);
    mockFanoutGroup.mockResolvedValue([]);
    // fanoutUserMentions echoes its recipients (실 구현과 동일 — 가시 필터 통과분 반환)
    mockFanoutUser.mockImplementation((_ctx: unknown, userIds: string[]) => Promise.resolve(userIds));
    mockFanoutAll.mockResolvedValue([]);
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'cls-1', isPrivate: false, type: 'TEXT', name: 'general' });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'STUDENT' });
  });

  function mockCreatedMessage(replyTo: unknown) {
    mockPrisma.message.create.mockResolvedValue({
      id: 'm-new', channelId: 'ch-1', content: '안녕',
      createdAt: new Date('2026-01-01T00:00:00Z'), updatedAt: new Date('2026-01-01T00:00:00Z'),
      user: { id: 'u-1', name: '나', globalRole: 'STUDENT', avatarUrl: null },
      attachments: [], replyTo,
    });
  }

  it('같은 채널·미삭제 부모면 replyToId로 생성하고 응답에 preview·userName 포함', async () => {
    mockPrisma.message.findUnique.mockResolvedValue({ id: 'p-1', channelId: 'ch-1', deletedAt: null, userId: 'u-2' });
    mockCreatedMessage({
      id: 'p-1', content: '원본 메시지', deletedAt: null,
      user: { name: '철수' }, _count: { attachments: 0 },
    });

    const res = await POST(postReq({ content: '안녕', replyToId: '11111111-1111-1111-1111-111111111111' }), ctx());
    expect(res.status).toBe(201);
    const createArg = mockPrisma.message.create.mock.calls[0]![0];
    expect(createArg.data.replyToId).toBe('p-1');
    const json = await res.json();
    expect(json.data.replyTo.userName).toBe('철수');
    expect(json.data.replyTo.preview).toBe('원본 메시지');
    expect(json.data.replyTo.preview.length).toBeGreaterThan(0);
  });

  it('다른 채널의 부모면 일반 메시지로 처리(replyToId 없음, replyTo null)', async () => {
    mockPrisma.message.findUnique.mockResolvedValue({ id: 'p-1', channelId: 'other-ch', deletedAt: null, userId: 'u-2' });
    mockCreatedMessage(null);

    const res = await POST(postReq({ content: '안녕', replyToId: '11111111-1111-1111-1111-111111111111' }), ctx());
    expect(res.status).toBe(201);
    const createArg = mockPrisma.message.create.mock.calls[0]![0];
    expect(createArg.data.replyToId).toBeUndefined();
    const json = await res.json();
    expect(json.data.replyTo).toBeNull();
  });

  it('타인 메시지에 답장하면 부모 작성자가 fanoutUserMentions·푸시 수신자에 포함', async () => {
    mockPrisma.message.findUnique.mockResolvedValue({ id: 'p-1', channelId: 'ch-1', deletedAt: null, userId: 'u-2' });
    mockCreatedMessage({ id: 'p-1', content: '원본', deletedAt: null, user: { name: '철수' }, _count: { attachments: 0 } });

    await POST(postReq({ content: '안녕', replyToId: '11111111-1111-1111-1111-111111111111' }), ctx());

    const fanoutUserArg = mockFanoutUser.mock.calls[0]![1] as string[];
    expect(fanoutUserArg).toContain('u-2');
    const pushArg = mockEmitMentionPush.mock.calls[0]![0] as { mentionRecipientIds: string[] };
    expect(pushArg.mentionRecipientIds).toContain('u-2');
  });

  it('본인 메시지에 답장하면 자기 자신은 수신자에 추가하지 않음', async () => {
    mockPrisma.message.findUnique.mockResolvedValue({ id: 'p-1', channelId: 'ch-1', deletedAt: null, userId: 'u-1' });
    mockCreatedMessage({ id: 'p-1', content: '원본', deletedAt: null, user: { name: '나' }, _count: { attachments: 0 } });

    await POST(postReq({ content: '안녕', replyToId: '11111111-1111-1111-1111-111111111111' }), ctx());

    const fanoutUserArg = mockFanoutUser.mock.calls[0]![1] as string[];
    expect(fanoutUserArg).not.toContain('u-1');
    const pushArg = mockEmitMentionPush.mock.calls[0]![0] as { mentionRecipientIds: string[] };
    expect(pushArg.mentionRecipientIds).not.toContain('u-1');
  });
});

describe('POST /api/v1/channels/:channelId/messages — 공지(ANNOUNCEMENT) 채널 게시 권한', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'STUDENT' } }); // globalRole STUDENT(=ADMIN 아님)
    mockCanAccess.mockResolvedValue(true);
    mockMaxUpload.mockResolvedValue(10_000_000);
    mockGetBlocked.mockResolvedValue([]);
    mockGetEmitter.mockResolvedValue({ to: () => ({ emit: vi.fn() }) });
    mockEmitMentionPush.mockResolvedValue(undefined);
    mockFanoutGroup.mockResolvedValue([]);
    mockFanoutUser.mockImplementation((_c: unknown, ids: string[]) => Promise.resolve(ids));
    mockFanoutAll.mockResolvedValue([]);
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'cls-1', isPrivate: false, type: 'ANNOUNCEMENT', name: 'notice' });
    mockPrisma.message.findUnique.mockResolvedValue(null);
    mockPrisma.message.create.mockResolvedValue({
      id: 'm-new', channelId: 'ch-1', content: '공지', createdAt: new Date('2026-01-01T00:00:00Z'), updatedAt: new Date('2026-01-01T00:00:00Z'),
      user: { id: 'u-1', name: '작성자', globalRole: 'STUDENT', avatarUrl: null }, attachments: [], replyTo: null,
    });
  });

  // 권한 재정의(2026-06-11): 공지 게시는 매니저·ADMIN 전용. 강사·보조강사 제외.
  it('강사(INSTRUCTOR)는 공지 채널 게시 불가 — 403', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'INSTRUCTOR' });
    const res = await POST(postReq({ content: '공지' }), ctx());
    expect(res.status).toBe(403);
  });

  it('보조강사(ASSISTANT)도 게시 불가 — 403', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'ASSISTANT' });
    const res = await POST(postReq({ content: '공지' }), ctx());
    expect(res.status).toBe(403);
  });

  it('매니저(MANAGER)는 게시 가능 — 201', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'MANAGER' });
    const res = await POST(postReq({ content: '공지' }), ctx());
    expect(res.status).toBe(201);
  });

  it('학생(STUDENT)은 게시 불가 — 403', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'STUDENT' });
    const res = await POST(postReq({ content: '공지' }), ctx());
    expect(res.status).toBe(403);
  });

  it('멘토(MENTOR)는 게시 불가 — 403 (매니저만)', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'MENTOR' });
    const res = await POST(postReq({ content: '공지' }), ctx());
    expect(res.status).toBe(403);
  });
});

describe('DELETE /api/v1/channels/:channelId/messages — 강의 채팅 일괄 삭제', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'STUDENT' } });
    mockGetEmitter.mockResolvedValue({ to: () => ({ emit: vi.fn() }) });
    mockPrisma.channel.findUnique.mockResolvedValue({ id: 'ch-1', type: 'LECTURE', classId: 'cls-1' });
    mockPrisma.message.updateMany.mockResolvedValue({ count: 12 });
  });

  it('매니저(MANAGER)는 LECTURE 채널 메시지를 일괄 소프트삭제 — count 반환', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'MANAGER' });
    const res = await DELETE(delReq(), ctx());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.count).toBe(12);
    // 소프트삭제: 미삭제분만 deletedAt 갱신
    const arg = mockPrisma.message.updateMany.mock.calls[0]![0];
    expect(arg.where).toEqual({ channelId: 'ch-1', deletedAt: null });
    expect(arg.data.deletedAt).toBeInstanceOf(Date);
  });

  it('글로벌 ADMIN은 enrollment 조회 없이 삭제 가능', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'admin-1', role: 'ADMIN' } });
    const res = await DELETE(delReq(), ctx());
    expect(res.status).toBe(200);
    expect(mockPrisma.enrollment.findUnique).not.toHaveBeenCalled();
  });

  it('학생(STUDENT)은 403 — 삭제 미수행', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'STUDENT' });
    const res = await DELETE(delReq(), ctx());
    expect(res.status).toBe(403);
    expect(mockPrisma.message.updateMany).not.toHaveBeenCalled();
  });

  it('강사(INSTRUCTOR)는 403 — 일괄 삭제는 매니저 전용', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'INSTRUCTOR' });
    const res = await DELETE(delReq(), ctx());
    expect(res.status).toBe(403);
    expect(mockPrisma.message.updateMany).not.toHaveBeenCalled();
  });

  it('LECTURE가 아닌 일반 채널이면 403 — 일반 채널 보호(회귀 가드)', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue({ id: 'ch-1', type: 'TEXT', classId: 'cls-1' });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'MANAGER' });
    const res = await DELETE(delReq(), ctx());
    expect(res.status).toBe(403);
    expect(mockPrisma.message.updateMany).not.toHaveBeenCalled();
  });

  it('존재하지 않는 채널이면 404', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue(null);
    const res = await DELETE(delReq(), ctx());
    expect(res.status).toBe(404);
  });

  it('미인증이면 401', async () => {
    mockAuth.mockResolvedValue(null);
    const res = await DELETE(delReq(), ctx());
    expect(res.status).toBe(401);
  });
});

describe('POST /api/v1/channels/:channelId/messages — LECTURE 강의 채팅 멘션/푸시 동작', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'STUDENT' } });
    mockCanAccess.mockResolvedValue(true);
    mockMaxUpload.mockResolvedValue(10_000_000);
    mockGetBlocked.mockResolvedValue([]);
    mockGetEmitter.mockResolvedValue({ to: () => ({ emit: vi.fn() }) });
    mockEmitMentionPush.mockResolvedValue(undefined);
    mockFanoutGroup.mockResolvedValue([]);
    mockFanoutUser.mockImplementation((_c: unknown, ids: string[]) => Promise.resolve(ids));
    mockFanoutAll.mockResolvedValue([]);
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'cls-1', isPrivate: false, type: 'LECTURE', name: '강의 채팅' });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'STUDENT' });
    mockPrisma.message.findUnique.mockResolvedValue(null);
    mockPrisma.message.create.mockResolvedValue({
      id: 'm-new', channelId: 'ch-1', content: '안녕', createdAt: new Date('2026-01-01T00:00:00Z'), updatedAt: new Date('2026-01-01T00:00:00Z'),
      user: { id: 'u-1', name: '나', globalRole: 'STUDENT', avatarUrl: null }, attachments: [], replyTo: null,
    });
  });

  // 회귀 가드: 과거 LECTURE는 멘션 fanout·푸시를 skip했음. 사이드바 노출 후 일반 채널처럼 동작해야 함.
  it('LECTURE 채널도 멘션 fanout·푸시가 호출됨(이전엔 skip)', async () => {
    const res = await POST(postReq({ content: '안녕' }), ctx());
    expect(res.status).toBe(201);
    expect(mockFanoutUser).toHaveBeenCalled();
    expect(mockEmitMentionPush).toHaveBeenCalled();
  });
});
