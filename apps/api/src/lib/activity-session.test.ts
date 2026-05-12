import { describe, it, expect, beforeEach, vi } from 'vitest';
import { _resetForTests, openSession, closeSession, recordChannelEnter, cleanupOrphans, getOpenSessionKey, closeAllForUser } from './activity-session.js';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    activitySession: {
      create: vi.fn(),
      update: vi.fn(),
      findMany: vi.fn(),
      updateMany: vi.fn(),
      findUnique: vi.fn(),
    },
  },
}));

vi.mock('./prisma.js', () => ({
  prisma: prismaMock,
}));

beforeEach(() => {
  _resetForTests();
  prismaMock.activitySession.create.mockReset();
  prismaMock.activitySession.update.mockReset();
  prismaMock.activitySession.findMany.mockReset();
  prismaMock.activitySession.updateMany.mockReset();
  prismaMock.activitySession.findUnique.mockReset();
});

describe('openSession', () => {
  it('첫 호출 시 row 생성 + state 등록', async () => {
    prismaMock.activitySession.create.mockResolvedValueOnce({ id: 'sess-1' });
    await openSession('user-1', 'class-A');
    expect(prismaMock.activitySession.create).toHaveBeenCalledOnce();
    expect(getOpenSessionKey('user-1', 'class-A')).toBe('sess-1');
  });

  it('이미 열린 세션이 있으면 ref count 증가, 새 row 생성 안 함', async () => {
    prismaMock.activitySession.create.mockResolvedValueOnce({ id: 'sess-1' });
    await openSession('user-1', 'class-A');
    await openSession('user-1', 'class-A'); // 같은 user/class 두 번째 탭
    expect(prismaMock.activitySession.create).toHaveBeenCalledOnce();
  });

  it('DB INSERT 실패 시 state 변경 안 함 (재시도 시 double-open 방지)', async () => {
    prismaMock.activitySession.create.mockRejectedValueOnce(new Error('db down'));
    await expect(openSession('user-1', 'class-A')).rejects.toThrow('db down');
    expect(getOpenSessionKey('user-1', 'class-A')).toBeNull();
  });
});

describe('closeSession', () => {
  it('단일 탭 close 시 row UPDATE (endedAt, durationMs)', async () => {
    prismaMock.activitySession.create.mockResolvedValueOnce({ id: 'sess-1' });
    const start = Date.now();
    vi.setSystemTime(start);
    await openSession('user-1', 'class-A');

    prismaMock.activitySession.findUnique.mockResolvedValueOnce({ startedAt: new Date(start) });

    vi.setSystemTime(start + 60_000); // 1분 후
    await closeSession('user-1', 'class-A');

    expect(prismaMock.activitySession.update).toHaveBeenCalledWith({
      where: { id: 'sess-1' },
      data: expect.objectContaining({ durationMs: 60_000 }),
    });
    expect(getOpenSessionKey('user-1', 'class-A')).toBeNull();
  });

  it('멀티탭: ref count 1로 감소, row 유지', async () => {
    prismaMock.activitySession.create.mockResolvedValueOnce({ id: 'sess-1' });
    await openSession('user-1', 'class-A');
    await openSession('user-1', 'class-A');

    await closeSession('user-1', 'class-A');
    expect(prismaMock.activitySession.update).not.toHaveBeenCalled();
    expect(getOpenSessionKey('user-1', 'class-A')).toBe('sess-1');

    prismaMock.activitySession.findUnique.mockResolvedValueOnce({ startedAt: new Date() });
    await closeSession('user-1', 'class-A');
    expect(prismaMock.activitySession.update).toHaveBeenCalledOnce();
    expect(getOpenSessionKey('user-1', 'class-A')).toBeNull();
  });

  it('열린 세션 없을 때 close 호출은 no-op', async () => {
    await closeSession('user-1', 'class-A');
    expect(prismaMock.activitySession.update).not.toHaveBeenCalled();
  });
});

describe('recordChannelEnter (클래스 이동 처리)', () => {
  it('첫 채널 진입 시 새 세션 open', async () => {
    prismaMock.activitySession.create.mockResolvedValueOnce({ id: 'sess-A' });
    await recordChannelEnter('user-1', 'class-A');
    expect(prismaMock.activitySession.create).toHaveBeenCalledOnce();
    expect(getOpenSessionKey('user-1', 'class-A')).toBe('sess-A');
  });

  it('다른 클래스 진입 시 이전 세션 close + 새 세션 open', async () => {
    prismaMock.activitySession.create
      .mockResolvedValueOnce({ id: 'sess-A' })
      .mockResolvedValueOnce({ id: 'sess-B' });
    prismaMock.activitySession.findUnique.mockResolvedValueOnce({ startedAt: new Date() });

    await recordChannelEnter('user-1', 'class-A');
    await recordChannelEnter('user-1', 'class-B');

    expect(prismaMock.activitySession.update).toHaveBeenCalledOnce();
    expect(prismaMock.activitySession.create).toHaveBeenCalledTimes(2);
    expect(getOpenSessionKey('user-1', 'class-A')).toBeNull();
    expect(getOpenSessionKey('user-1', 'class-B')).toBe('sess-B');
  });

  it('같은 클래스에 다시 진입 (이미 열려있음) → no-op', async () => {
    prismaMock.activitySession.create.mockResolvedValueOnce({ id: 'sess-A' });
    await recordChannelEnter('user-1', 'class-A');
    prismaMock.activitySession.create.mockReset();

    await recordChannelEnter('user-1', 'class-A');
    expect(prismaMock.activitySession.create).not.toHaveBeenCalled();
  });

  it('invariant: 한 사용자는 동시에 1개 클래스만 open', async () => {
    prismaMock.activitySession.create
      .mockResolvedValueOnce({ id: 'sess-A' })
      .mockResolvedValueOnce({ id: 'sess-B' })
      .mockResolvedValueOnce({ id: 'sess-C' });
    prismaMock.activitySession.findUnique
      .mockResolvedValueOnce({ startedAt: new Date() })
      .mockResolvedValueOnce({ startedAt: new Date() });

    await recordChannelEnter('user-1', 'class-A');
    await recordChannelEnter('user-1', 'class-B');
    await recordChannelEnter('user-1', 'class-C');

    expect(getOpenSessionKey('user-1', 'class-A')).toBeNull();
    expect(getOpenSessionKey('user-1', 'class-B')).toBeNull();
    expect(getOpenSessionKey('user-1', 'class-C')).toBe('sess-C');
  });
});

describe('cleanupOrphans', () => {
  it('endedAt=null인 row들을 startedAt + min(24h, now-startedAt) 으로 close', async () => {
    const now = new Date('2026-05-12T12:00:00Z');
    vi.setSystemTime(now);

    const sixHoursAgo = new Date(now.getTime() - 6 * 60 * 60_000);
    const fortyEightHoursAgo = new Date(now.getTime() - 48 * 60 * 60_000);

    prismaMock.activitySession.findMany.mockResolvedValueOnce([
      { id: 'orphan-1', startedAt: sixHoursAgo },
      { id: 'orphan-2', startedAt: fortyEightHoursAgo },
    ]);
    prismaMock.activitySession.update.mockResolvedValue({});

    await cleanupOrphans();

    expect(prismaMock.activitySession.update).toHaveBeenCalledTimes(2);
    const call1 = prismaMock.activitySession.update.mock.calls[0]![0];
    expect(call1.where).toEqual({ id: 'orphan-1' });
    expect(call1.data.durationMs).toBe(6 * 60 * 60_000);

    const call2 = prismaMock.activitySession.update.mock.calls[1]![0];
    expect(call2.where).toEqual({ id: 'orphan-2' });
    expect(call2.data.durationMs).toBe(24 * 60 * 60_000); // 24h cap
  });

  it('orphan 0개일 때 update 호출 없이 종료', async () => {
    prismaMock.activitySession.findMany.mockResolvedValueOnce([]);
    await cleanupOrphans();
    expect(prismaMock.activitySession.update).not.toHaveBeenCalled();
  });
});

describe('closeAllForUser', () => {
  it('한 사용자의 모든 열린 세션 close', async () => {
    prismaMock.activitySession.create.mockResolvedValueOnce({ id: 'sess-A' });
    prismaMock.activitySession.findUnique.mockResolvedValueOnce({ startedAt: new Date() });

    await openSession('user-1', 'class-A');
    expect(getOpenSessionKey('user-1', 'class-A')).toBe('sess-A');

    await closeAllForUser('user-1');
    expect(prismaMock.activitySession.update).toHaveBeenCalledOnce();
    expect(getOpenSessionKey('user-1', 'class-A')).toBeNull();
  });

  it('다른 사용자의 세션은 건드리지 않음', async () => {
    prismaMock.activitySession.create
      .mockResolvedValueOnce({ id: 'sess-A' })
      .mockResolvedValueOnce({ id: 'sess-B' });
    prismaMock.activitySession.findUnique.mockResolvedValueOnce({ startedAt: new Date() });

    await openSession('user-1', 'class-A');
    await openSession('user-2', 'class-B');

    await closeAllForUser('user-1');
    expect(prismaMock.activitySession.update).toHaveBeenCalledOnce();
    expect(getOpenSessionKey('user-1', 'class-A')).toBeNull();
    expect(getOpenSessionKey('user-2', 'class-B')).toBe('sess-B');
  });

  it('열린 세션 없을 때 update 호출 없이 종료', async () => {
    await closeAllForUser('user-1');
    expect(prismaMock.activitySession.update).not.toHaveBeenCalled();
  });
});
