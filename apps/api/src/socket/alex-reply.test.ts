import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Server } from 'socket.io';

const { configMock } = vi.hoisted(() => ({
  configMock: { alex: { apiUrl: 'http://alex.test/chat', apiKey: '', botUserId: 'bot1', timeoutMs: 5000 } },
}));
vi.mock('../config/env.js', () => ({ config: configMock }));

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: { message: { create: vi.fn() } },
}));
vi.mock('../lib/prisma.js', () => ({ prisma: prismaMock }));

const { callAlexMock } = vi.hoisted(() => ({ callAlexMock: vi.fn() }));
vi.mock('../lib/alex/client.js', () => ({
  callAlex: callAlexMock,
  newAlexReqId: () => 'alex-test-req',
}));

import { maybeReplyAsAlex } from './alex-reply.js';

// bot1 < user1 정렬 → 'dm:bot1:user1'. getDmParticipants는 실제(순수) 함수 사용.
const ALEX_DM = { type: 'DM', name: 'dm:bot1:user1' };

function makeIo() {
  const emit = vi.fn();
  const to = vi.fn().mockReturnValue({ emit });
  return { io: { to } as unknown as Server, to, emit };
}

const baseArgs = {
  channel: ALEX_DM,
  channelId: 'c1',
  senderId: 'user1',
  senderName: 'User One',
  content: '안녕 ALEX',
};

beforeEach(() => {
  vi.clearAllMocks();
  configMock.alex.botUserId = 'bot1';
});

describe('maybeReplyAsAlex — 게이트', () => {
  it('botUserId 미설정이면 호출 안 함', () => {
    configMock.alex.botUserId = '';
    const { io } = makeIo();
    maybeReplyAsAlex({ io, ...baseArgs });
    expect(callAlexMock).not.toHaveBeenCalled();
  });

  it('DM이 아니면 호출 안 함', () => {
    const { io } = makeIo();
    maybeReplyAsAlex({ io, ...baseArgs, channel: { type: 'TEXT', name: 'general' } });
    expect(callAlexMock).not.toHaveBeenCalled();
  });

  it('보낸이가 봇 자신이면 호출 안 함(무한루프 방지)', () => {
    const { io } = makeIo();
    maybeReplyAsAlex({ io, ...baseArgs, senderId: 'bot1' });
    expect(callAlexMock).not.toHaveBeenCalled();
  });

  it('참가자에 봇이 없으면 호출 안 함', () => {
    const { io } = makeIo();
    maybeReplyAsAlex({ io, ...baseArgs, channel: { type: 'DM', name: 'dm:user1:user2' } });
    expect(callAlexMock).not.toHaveBeenCalled();
  });
});

describe('maybeReplyAsAlex — 자동응답', () => {
  it('ALEX DM이면 callAlex 호출 → 봇 메시지 저장 + 채널 브로드캐스트', async () => {
    callAlexMock.mockResolvedValue({ answer: '반가워요!' });
    prismaMock.message.create.mockResolvedValue({
      id: 'm1',
      channelId: 'c1',
      content: '반가워요!',
      createdAt: new Date('2026-06-02T00:00:00.000Z'),
      user: { id: 'bot1', name: 'ALEX', avatarUrl: null },
    });

    const { io, to, emit } = makeIo();
    maybeReplyAsAlex({ io, ...baseArgs });

    await vi.waitFor(() =>
      expect(emit).toHaveBeenCalledWith('chat:message:received', expect.objectContaining({ id: 'm1' })),
    );

    // reqId(상관 ID)는 매 호출 랜덤이라 objectContaining으로 나머지 필드만 검증.
    expect(callAlexMock).toHaveBeenCalledWith(
      expect.objectContaining({
        query: '안녕 ALEX',
        userId: '1702',
        courseId: 'kdt-frontend-16th',
        username: 'User One',
        reqId: expect.any(String),
      }),
    );
    expect(prismaMock.message.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { channelId: 'c1', userId: 'bot1', content: '반가워요!' } }),
    );
    expect(to).toHaveBeenCalledWith('channel:c1');
    expect(emit).toHaveBeenCalledWith(
      'chat:message:received',
      expect.objectContaining({ id: 'm1', userId: 'bot1', content: '반가워요!', isDirectMessage: true }),
    );
    // "ALEX가 입력 중…" 발신 + 종료
    expect(emit).toHaveBeenCalledWith('chat:typing', expect.objectContaining({ userId: 'bot1', userName: 'ALEX' }));
    expect(emit).toHaveBeenCalledWith('chat:typing:stop', expect.objectContaining({ userId: 'bot1' }));
  });

  it('답변이 없으면(null) 메시지 저장/브로드캐스트 안 함', async () => {
    callAlexMock.mockResolvedValue(null);
    const { io, emit } = makeIo();
    maybeReplyAsAlex({ io, ...baseArgs });

    await vi.waitFor(() => expect(callAlexMock).toHaveBeenCalled());
    expect(prismaMock.message.create).not.toHaveBeenCalled();
    // 타이핑 emit은 있어도, 실제 메시지 브로드캐스트는 없어야 함.
    expect(emit).not.toHaveBeenCalledWith('chat:message:received', expect.anything());
  });
});
