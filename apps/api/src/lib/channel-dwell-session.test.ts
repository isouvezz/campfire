import { describe, it, expect, beforeEach, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    channelDwellSession: {
      create: vi.fn(),
      update: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

vi.mock('./prisma.js', () => ({
  prisma: prismaMock,
}));

import {
  _resetForTests,
  openSession,
  closeSession,
  recordChannelEnter,
  closeAllForUser,
  cleanupOrphans,
  getOpenSessionKey,
} from './channel-dwell-session.js';

beforeEach(() => {
  _resetForTests();
  prismaMock.channelDwellSession.create.mockReset();
  prismaMock.channelDwellSession.update.mockReset();
  prismaMock.channelDwellSession.findUnique.mockReset();
  prismaMock.channelDwellSession.findMany.mockReset();
});

describe('openSession', () => {
  it('첫 호출 시 row 생성 + state 등록', async () => {
    prismaMock.channelDwellSession.create.mockResolvedValueOnce({ id: 'dwell-1' });
    await openSession('user-1', 'ch-A', 'class-X');
    expect(prismaMock.channelDwellSession.create).toHaveBeenCalledOnce();
    expect(getOpenSessionKey('user-1', 'ch-A')).toBe('dwell-1');
  });

  it('이미 열린 세션이면 ref count++, 새 row 생성 안 함', async () => {
    prismaMock.channelDwellSession.create.mockResolvedValueOnce({ id: 'dwell-1' });
    await openSession('user-1', 'ch-A', 'class-X');
    await openSession('user-1', 'ch-A', 'class-X');
    expect(prismaMock.channelDwellSession.create).toHaveBeenCalledOnce();
  });

  it('DB INSERT 실패 시 state 변경 안 함', async () => {
    prismaMock.channelDwellSession.create.mockRejectedValueOnce(new Error('db down'));
    await expect(openSession('user-1', 'ch-A', 'class-X')).rejects.toThrow('db down');
    expect(getOpenSessionKey('user-1', 'ch-A')).toBeNull();
  });
});

describe('closeSession', () => {
  it('단일 탭 close 시 UPDATE + state 제거', async () => {
    prismaMock.channelDwellSession.create.mockResolvedValueOnce({ id: 'dwell-1' });
    const start = Date.now();
    vi.setSystemTime(start);
    await openSession('user-1', 'ch-A', 'class-X');

    prismaMock.channelDwellSession.findUnique.mockResolvedValueOnce({ startedAt: new Date(start) });
    vi.setSystemTime(start + 90_000);
    await closeSession('user-1', 'ch-A');

    expect(prismaMock.channelDwellSession.update).toHaveBeenCalledWith({
      where: { id: 'dwell-1' },
      data: expect.objectContaining({ durationMs: 90_000 }),
    });
    expect(getOpenSessionKey('user-1', 'ch-A')).toBeNull();
  });

  it('멀티탭: ref count 감소, row 유지', async () => {
    prismaMock.channelDwellSession.create.mockResolvedValueOnce({ id: 'dwell-1' });
    await openSession('user-1', 'ch-A', 'class-X');
    await openSession('user-1', 'ch-A', 'class-X');

    await closeSession('user-1', 'ch-A');
    expect(prismaMock.channelDwellSession.update).not.toHaveBeenCalled();
    expect(getOpenSessionKey('user-1', 'ch-A')).toBe('dwell-1');

    prismaMock.channelDwellSession.findUnique.mockResolvedValueOnce({ startedAt: new Date() });
    await closeSession('user-1', 'ch-A');
    expect(prismaMock.channelDwellSession.update).toHaveBeenCalledOnce();
  });

  it('열린 세션 없을 때 close 호출은 no-op', async () => {
    await closeSession('user-1', 'ch-A');
    expect(prismaMock.channelDwellSession.update).not.toHaveBeenCalled();
  });
});

describe('recordChannelEnter', () => {
  it('첫 채널 진입 시 새 세션', async () => {
    prismaMock.channelDwellSession.create.mockResolvedValueOnce({ id: 'dwell-A' });
    await recordChannelEnter('user-1', 'ch-A', 'class-X');
    expect(prismaMock.channelDwellSession.create).toHaveBeenCalledOnce();
    expect(getOpenSessionKey('user-1', 'ch-A')).toBe('dwell-A');
  });

  it('다른 채널 진입 시 이전 close + 새 open', async () => {
    prismaMock.channelDwellSession.create
      .mockResolvedValueOnce({ id: 'dwell-A' })
      .mockResolvedValueOnce({ id: 'dwell-B' });
    prismaMock.channelDwellSession.findUnique.mockResolvedValueOnce({ startedAt: new Date() });

    await recordChannelEnter('user-1', 'ch-A', 'class-X');
    await recordChannelEnter('user-1', 'ch-B', 'class-X');

    expect(prismaMock.channelDwellSession.update).toHaveBeenCalledOnce();
    expect(prismaMock.channelDwellSession.create).toHaveBeenCalledTimes(2);
    expect(getOpenSessionKey('user-1', 'ch-A')).toBeNull();
    expect(getOpenSessionKey('user-1', 'ch-B')).toBe('dwell-B');
  });

  it('같은 채널 재진입 → no-op', async () => {
    prismaMock.channelDwellSession.create.mockResolvedValueOnce({ id: 'dwell-A' });
    await recordChannelEnter('user-1', 'ch-A', 'class-X');
    prismaMock.channelDwellSession.create.mockReset();

    await recordChannelEnter('user-1', 'ch-A', 'class-X');
    expect(prismaMock.channelDwellSession.create).not.toHaveBeenCalled();
  });

  it('invariant: 한 사용자는 1개 채널만 active', async () => {
    prismaMock.channelDwellSession.create
      .mockResolvedValueOnce({ id: 'dwell-A' })
      .mockResolvedValueOnce({ id: 'dwell-B' })
      .mockResolvedValueOnce({ id: 'dwell-C' });
    prismaMock.channelDwellSession.findUnique
      .mockResolvedValueOnce({ startedAt: new Date() })
      .mockResolvedValueOnce({ startedAt: new Date() });

    await recordChannelEnter('user-1', 'ch-A', 'class-X');
    await recordChannelEnter('user-1', 'ch-B', 'class-X');
    await recordChannelEnter('user-1', 'ch-C', 'class-X');

    expect(getOpenSessionKey('user-1', 'ch-A')).toBeNull();
    expect(getOpenSessionKey('user-1', 'ch-B')).toBeNull();
    expect(getOpenSessionKey('user-1', 'ch-C')).toBe('dwell-C');
  });
});

describe('closeAllForUser', () => {
  it('한 사용자의 모든 열린 채널 세션 close', async () => {
    prismaMock.channelDwellSession.create.mockResolvedValueOnce({ id: 'dwell-A' });
    prismaMock.channelDwellSession.findUnique.mockResolvedValueOnce({ startedAt: new Date() });

    await openSession('user-1', 'ch-A', 'class-X');
    await closeAllForUser('user-1');

    expect(prismaMock.channelDwellSession.update).toHaveBeenCalledOnce();
    expect(getOpenSessionKey('user-1', 'ch-A')).toBeNull();
  });

  it('다른 사용자의 세션은 건드리지 않음', async () => {
    prismaMock.channelDwellSession.create
      .mockResolvedValueOnce({ id: 'dwell-A' })
      .mockResolvedValueOnce({ id: 'dwell-B' });
    prismaMock.channelDwellSession.findUnique.mockResolvedValueOnce({ startedAt: new Date() });

    await openSession('user-1', 'ch-A', 'class-X');
    await openSession('user-2', 'ch-B', 'class-Y');

    await closeAllForUser('user-1');
    expect(prismaMock.channelDwellSession.update).toHaveBeenCalledOnce();
    expect(getOpenSessionKey('user-1', 'ch-A')).toBeNull();
    expect(getOpenSessionKey('user-2', 'ch-B')).toBe('dwell-B');
  });

  it('열린 세션 없을 때 update 호출 없이 종료', async () => {
    await closeAllForUser('user-1');
    expect(prismaMock.channelDwellSession.update).not.toHaveBeenCalled();
  });
});

describe('cleanupOrphans', () => {
  it('endedAt=null row를 startedAt + min(24h, elapsed)로 close', async () => {
    const now = new Date('2026-05-12T12:00:00Z');
    vi.setSystemTime(now);

    const sixHoursAgo = new Date(now.getTime() - 6 * 60 * 60_000);
    const fortyEightHoursAgo = new Date(now.getTime() - 48 * 60 * 60_000);

    prismaMock.channelDwellSession.findMany.mockResolvedValueOnce([
      { id: 'orphan-1', startedAt: sixHoursAgo },
      { id: 'orphan-2', startedAt: fortyEightHoursAgo },
    ]);
    prismaMock.channelDwellSession.update.mockResolvedValue({});

    await cleanupOrphans();

    expect(prismaMock.channelDwellSession.update).toHaveBeenCalledTimes(2);
    const call1 = prismaMock.channelDwellSession.update.mock.calls[0]![0];
    expect(call1.data.durationMs).toBe(6 * 60 * 60_000);

    const call2 = prismaMock.channelDwellSession.update.mock.calls[1]![0];
    expect(call2.data.durationMs).toBe(24 * 60 * 60_000); // 24h cap
  });

  it('orphan 0개일 때 update 호출 없이 종료', async () => {
    prismaMock.channelDwellSession.findMany.mockResolvedValueOnce([]);
    await cleanupOrphans();
    expect(prismaMock.channelDwellSession.update).not.toHaveBeenCalled();
  });
});
