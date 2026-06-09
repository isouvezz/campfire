import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: { upsert: vi.fn() },
    message: { create: vi.fn() },
  },
}));
vi.mock('@/lib/socket-emitter', () => ({ getEmitter: vi.fn() }));
vi.mock('@/lib/lecture-chat-channel', () => ({ getOrCreateLectureChannel: vi.fn() }));

import { lectureSystemMessageContent, postLectureSystemMessage } from './lecture-system-message';
import { prisma } from '@/lib/prisma';
import { getEmitter } from '@/lib/socket-emitter';
import { getOrCreateLectureChannel } from '@/lib/lecture-chat-channel';

const asMock = (f: unknown) => f as ReturnType<typeof vi.fn>;

describe('lectureSystemMessageContent', () => {
  it('open/close 문구', () => {
    expect(lectureSystemMessageContent('open')).toBe('🎬 강의가 시작되었습니다.');
    expect(lectureSystemMessageContent('close')).toBe('🛑 강의가 종료되었습니다.');
  });
});

describe('postLectureSystemMessage', () => {
  const emit = vi.fn();
  const to = vi.fn().mockReturnValue({ emit });

  beforeEach(() => {
    vi.clearAllMocks();
    asMock(getOrCreateLectureChannel).mockResolvedValue('ch1');
    asMock(prisma.user.upsert).mockResolvedValue({ id: 'lecture-bot', name: '강의 봇', avatarUrl: null });
    asMock(prisma.message.create).mockResolvedValue({ id: 'm1', createdAt: new Date('2026-06-09T00:00:00.000Z') });
    asMock(getEmitter).mockResolvedValue({ to });
  });

  it('강의 봇 author로 메시지 생성 + 강의 채널에 chat:message:received broadcast', async () => {
    await postLectureSystemMessage('cls1', 'open');

    expect(getOrCreateLectureChannel).toHaveBeenCalledWith('cls1');
    expect(asMock(prisma.message.create).mock.calls[0]![0].data).toMatchObject({
      channelId: 'ch1', userId: 'lecture-bot', content: '🎬 강의가 시작되었습니다.',
    });
    expect(to).toHaveBeenCalledWith('channel:ch1');
    expect(emit).toHaveBeenCalledWith('chat:message:received', expect.objectContaining({
      id: 'm1', channelId: 'ch1', userId: 'lecture-bot', userName: '강의 봇',
      isBot: true, content: '🎬 강의가 시작되었습니다.',
    }));
  });

  it('close 이벤트는 종료 문구로 게시', async () => {
    await postLectureSystemMessage('cls1', 'close');
    expect(asMock(prisma.message.create).mock.calls[0]![0].data.content).toBe('🛑 강의가 종료되었습니다.');
  });

  it('실패해도 throw하지 않음(best-effort)', async () => {
    asMock(prisma.message.create).mockRejectedValue(new Error('db down'));
    await expect(postLectureSystemMessage('cls1', 'open')).resolves.toBeUndefined();
  });
});
