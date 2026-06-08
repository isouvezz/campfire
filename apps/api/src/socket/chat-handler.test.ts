import { describe, it, expect, vi, beforeEach } from 'vitest';

// chat-handler는 많은 lib/shared에 의존하지만, 답장(replyToId) 테스트는
// 부모검증→create data/include→ack/broadcast 직렬화→원작성자 알림 union만 본다.
// 그 외 의존성(fanout/푸시/프로파니티/메트릭)은 호출 배선만 관찰하면 충분.

type CreateArgs = { data: { replyToId?: string; content?: string; mentions?: unknown }; include?: unknown };
const messageCreate = vi.fn<(args: CreateArgs) => Promise<unknown>>();
const messageFindUnique = vi.fn();
const channelFindUnique = vi.fn();
const enrollmentFindUnique = vi.fn();

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    message: { create: (args: CreateArgs) => messageCreate(args), findUnique: (...a: unknown[]) => messageFindUnique(...a) },
    channel: { findUnique: (...a: unknown[]) => channelFindUnique(...a) },
    enrollment: { findUnique: (...a: unknown[]) => enrollmentFindUnique(...a) },
  },
}));

vi.mock('../lib/metrics.js', () => ({
  chatMessagesCounter: { inc: vi.fn() },
  chatMessageLatency: { observe: vi.fn() },
}));

const fanoutUserMention = vi.fn(async (_ctx: { userIds: string[] }) => [] as string[]);
vi.mock('./fanout-user-mention.js', () => ({ fanoutUserMentionNotifications: (ctx: { userIds: string[] }) => fanoutUserMention(ctx) }));
vi.mock('./group-mention-fanout.js', () => ({ fanoutGroupMentionNotifications: vi.fn(async () => [] as string[]) }));
vi.mock('./fanout-all-mention.js', () => ({ fanoutAllMentionNotifications: vi.fn(async () => [] as string[]) }));

vi.mock('../lib/activity-session.js', () => ({ recordChannelEnter: vi.fn(async () => {}) }));
vi.mock('../lib/dwell-session.js', () => ({ openDwellSession: vi.fn(async () => {}) }));
vi.mock('./dwell-emitter.js', () => ({ emitDwellUpdate: vi.fn() }));
vi.mock('../lib/dm-name.js', () => ({ isDmParticipant: vi.fn(() => true), getDmParticipants: vi.fn(() => []) }));
vi.mock('./rate-limit.js', () => ({ rateLimit: vi.fn(() => true) }));
vi.mock('../lib/blocks.js', () => ({ isBlockedBy: vi.fn(async () => false) }));
vi.mock('../lib/moderation/notify-profanity.js', () => ({ notifyProfanity: vi.fn() }));

const dispatchMentionPush = vi.fn<(input: { mentionRecipientIds: string[] }) => Promise<void>>(async () => {});
vi.mock('../lib/push/dispatch-mention-push.js', () => ({ dispatchMentionPush: (input: { mentionRecipientIds: string[] }) => dispatchMentionPush(input) }));

// shared — 멘션 파서/프로파니티/권한은 기본 무해값. buildReplyPreview는 실제 동작 필요(preview 비어있음 검증).
vi.mock('@campfire/shared', async (orig) => {
  const actual = await orig<typeof import('@campfire/shared')>();
  return {
    ...actual,
    isManagementRole: () => false,
    canAccessChannelContent: vi.fn(async () => true),
    parseContentMentions: () => ({ groupSlugs: [], groupIds: [], mentionsEveryone: false }),
    resolveMentionedGroupIds: vi.fn(async () => [] as string[]),
    scanProfanity: (content: string) => ({ masked: content, matches: [] as string[] }),
  };
});

import { registerChatHandlers } from './chat-handler.js';

type Handler = (...args: unknown[]) => unknown;

function makeIo() {
  return { to: vi.fn(() => ({ emit: vi.fn() })), in: vi.fn(() => ({ socketsJoin: vi.fn(), socketsLeave: vi.fn() })) } as never;
}

function makeSocket(userId: string, role = 'STUDENT') {
  const handlers = new Map<string, Handler>();
  const toEmit = vi.fn();
  const socket = {
    id: 'sock1',
    user: { id: userId, name: 'Sender', role },
    join: vi.fn(),
    leave: vi.fn(),
    emit: vi.fn(),
    to: vi.fn(() => ({ emit: toEmit })),
    volatile: { to: vi.fn(() => ({ emit: vi.fn() })) },
    on: (event: string, fn: Handler) => { handlers.set(event, fn); },
  };
  const fire = (event: string, ...args: unknown[]) => handlers.get(event)?.(...args);
  return { socket, fire, toEmit };
}

const SENDER = 'u-sender';
const CH = 'ch-1';
// replyToId는 스키마상 uuid여야 함(min(1) 아님). 부모 id는 mock 반환값이라 값 자체는 자유지만 일관성 위해 동일 uuid 사용.
const PARENT = '11111111-1111-1111-1111-111111111111';

function setupChannel(type = 'TEXT') {
  channelFindUnique.mockResolvedValue({ classId: 'cls-1', isPrivate: false, type, name: 'general' });
  enrollmentFindUnique.mockResolvedValue({ id: 'e1', role: 'STUDENT' });
}

// create가 반환하는 메시지 — include.replyTo는 인자에 따라 테스트에서 별도 지정.
function createReturns(replyTo: unknown = null) {
  messageCreate.mockImplementation(async (args: CreateArgs) => ({
    id: 'msg-new',
    channelId: CH,
    userId: SENDER,
    content: (args.data.content as string) ?? '',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    user: { avatarUrl: null },
    replyTo,
  }));
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('chat:message:send 답장(replyToId)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fanoutUserMention.mockResolvedValue([]);
    dispatchMentionPush.mockResolvedValue(undefined);
  });

  it('같은 채널·미삭제 부모면 replyToId로 create + ack/broadcast의 replyTo.preview 비어있지 않음', async () => {
    setupChannel('TEXT');
    messageFindUnique.mockResolvedValue({ id: PARENT, channelId: CH, deletedAt: null, userId: 'u-other' });
    createReturns({ id: PARENT, content: '부모 메시지 본문', deletedAt: null, user: { name: 'Author' }, _count: { attachments: 0 } });

    const io = makeIo();
    const { socket, fire, toEmit } = makeSocket(SENDER);
    registerChatHandlers(io, socket as never);

    const ack = vi.fn();
    await fire('chat:message:send', { channelId: CH, content: '답장합니다', replyToId: PARENT }, ack);
    await tick();

    // create가 replyToId 포함
    const createArgs = messageCreate.mock.calls[0]![0];
    expect(createArgs.data.replyToId).toBe(PARENT);

    // ack의 replyTo
    const ackPayload = ack.mock.calls[0]![0] as { ok: boolean; replyTo: { preview: string } };
    expect(ackPayload.ok).toBe(true);
    expect(ackPayload.replyTo).toMatchObject({ id: PARENT, userName: 'Author', isDeleted: false });
    expect(ackPayload.replyTo.preview.length).toBeGreaterThan(0);

    // broadcast의 replyTo
    const bcast = toEmit.mock.calls.find((c) => c[0] === 'chat:message:received')?.[1] as { replyTo: { preview: string } };
    expect(bcast.replyTo).toMatchObject({ id: PARENT, userName: 'Author', isDeleted: false });
    expect(bcast.replyTo.preview.length).toBeGreaterThan(0);
  });

  it('부모가 다른 채널이면 replyToId 없이 생성 + replyTo null', async () => {
    setupChannel('TEXT');
    messageFindUnique.mockResolvedValue({ id: PARENT, channelId: 'other-ch', deletedAt: null, userId: 'u-other' });
    createReturns(null);

    const io = makeIo();
    const { socket, fire, toEmit } = makeSocket(SENDER);
    registerChatHandlers(io, socket as never);

    const ack = vi.fn();
    await fire('chat:message:send', { channelId: CH, content: '답장합니다', replyToId: PARENT }, ack);
    await tick();

    const createArgs = messageCreate.mock.calls[0]![0];
    expect(createArgs.data.replyToId).toBeUndefined();
    expect((ack.mock.calls[0]![0] as { replyTo: unknown }).replyTo).toBeNull();
    const bcast = toEmit.mock.calls.find((c) => c[0] === 'chat:message:received')?.[1] as { replyTo: unknown };
    expect(bcast.replyTo).toBeNull();
  });

  it('부모가 삭제됨이면 replyToId 없이 생성 + replyTo null', async () => {
    setupChannel('TEXT');
    messageFindUnique.mockResolvedValue({ id: PARENT, channelId: CH, deletedAt: new Date(), userId: 'u-other' });
    createReturns(null);

    const io = makeIo();
    const { socket, fire } = makeSocket(SENDER);
    registerChatHandlers(io, socket as never);

    const ack = vi.fn();
    await fire('chat:message:send', { channelId: CH, content: '답장합니다', replyToId: PARENT }, ack);
    await tick();

    expect(messageCreate.mock.calls[0]![0].data.replyToId).toBeUndefined();
    expect((ack.mock.calls[0]![0] as { replyTo: unknown }).replyTo).toBeNull();
  });

  it('타인 메시지 답장 → 원작성자 id가 in-app fanout(user mention)·push 수신자 둘 다 도달', async () => {
    setupChannel('TEXT');
    messageFindUnique.mockResolvedValue({ id: PARENT, channelId: CH, deletedAt: null, userId: 'u-other' });
    createReturns({ id: PARENT, content: '부모', deletedAt: null, user: { name: 'Author' }, _count: { attachments: 0 } });
    // fanout이 수신자를 그대로 반환한다고 가정(가시성 통과) → push 수신자에도 들어감
    fanoutUserMention.mockImplementation(async (ctx: { userIds: string[] }) => ctx.userIds);

    const io = makeIo();
    const { socket, fire } = makeSocket(SENDER);
    registerChatHandlers(io, socket as never);

    await fire('chat:message:send', { channelId: CH, content: '답장', replyToId: PARENT }, vi.fn());
    await tick();

    // in-app: user mention fanout이 원작성자를 포함해 호출됨
    const fanoutCall = fanoutUserMention.mock.calls[0]![0];
    expect(fanoutCall.userIds).toContain('u-other');

    // push: dispatchMentionPush 수신자에도 도달
    const pushCall = dispatchMentionPush.mock.calls[0]![0];
    expect(pushCall.mentionRecipientIds).toContain('u-other');
  });

  it('자기 메시지 답장(self-reply) → 원작성자 알림 추가 안 함', async () => {
    setupChannel('TEXT');
    messageFindUnique.mockResolvedValue({ id: PARENT, channelId: CH, deletedAt: null, userId: SENDER });
    createReturns({ id: PARENT, content: '부모', deletedAt: null, user: { name: 'Sender' }, _count: { attachments: 0 } });
    fanoutUserMention.mockImplementation(async (ctx: { userIds: string[] }) => ctx.userIds);

    const io = makeIo();
    const { socket, fire } = makeSocket(SENDER);
    registerChatHandlers(io, socket as never);

    await fire('chat:message:send', { channelId: CH, content: '내 글에 답장', replyToId: PARENT }, vi.fn());
    await tick();

    // user mention fanout은 빈 수신자(자기 자신 제외)거나 아예 호출 안 됨
    if (fanoutUserMention.mock.calls.length > 0) {
      expect(fanoutUserMention.mock.calls[0]![0].userIds).not.toContain(SENDER);
    }
    const pushCall = dispatchMentionPush.mock.calls[0]?.[0];
    if (pushCall) expect(pushCall.mentionRecipientIds).not.toContain(SENDER);
  });
});
