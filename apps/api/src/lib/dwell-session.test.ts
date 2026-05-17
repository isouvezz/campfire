import { describe, it, expect, beforeEach, vi } from 'vitest';

// Prisma mock — channel-dwell-session.test.ts와 동일한 hoisted vi.mock 패턴.
// $transaction은 콜백을 받아 tx 객체로 즉시 호출 (실제 트랜잭션은 통합 테스트로 검증).
const { prismaMock } = vi.hoisted(() => {
  const dwell = {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  };
  // $transaction은 가변 인수를 받음 (콜백 + 옵션). 옵션 캡처를 위해 (...args) 시그니처로.
  const $transaction = vi.fn(
    async (...args: unknown[]): Promise<unknown> => {
      const cb = args[0] as (tx: unknown) => Promise<unknown>;
      return cb({ dwellSession: dwell });
    },
  );
  return {
    prismaMock: {
      dwellSession: dwell,
      $transaction,
    },
  };
});

vi.mock('./prisma.js', () => ({
  prisma: prismaMock,
}));

// Prisma.JsonNull / Prisma.InputJsonValue 모킹: 실제 enum/값을 import하면 무거우므로
// JsonNull만 sentinel 객체로 stub.
vi.mock('@prisma/client', async () => {
  return {
    Prisma: {
      JsonNull: { __prismaJsonNull: true },
    },
  };
});

import {
  openDwellSession,
  closeDwellSession,
  closeAllForUser,
  cleanupOrphans,
} from './dwell-session.js';

beforeEach(() => {
  prismaMock.dwellSession.findFirst.mockReset();
  prismaMock.dwellSession.findMany.mockReset();
  prismaMock.dwellSession.create.mockReset();
  prismaMock.dwellSession.update.mockReset();
  prismaMock.dwellSession.updateMany.mockReset();
  prismaMock.$transaction.mockClear();
  // 기본: $transaction은 콜백을 즉시 실행
  prismaMock.$transaction.mockImplementation(async (...args: unknown[]) => {
    const cb = args[0] as (tx: unknown) => Promise<unknown>;
    return cb({ dwellSession: prismaMock.dwellSession });
  });
});

describe('openDwellSession', () => {
  it('opens new session', async () => {
    prismaMock.dwellSession.findFirst.mockResolvedValueOnce(null);
    prismaMock.dwellSession.create.mockResolvedValueOnce({
      id: 'd-1',
      userId: 'u-1',
      classId: 'c-1',
      type: 'CHAT_CHANNEL',
      targetId: 'ch-A',
      startedAt: new Date(),
      endedAt: null,
      metaJson: null,
    });

    const row = await openDwellSession({
      userId: 'u-1',
      classId: 'c-1',
      type: 'CHAT_CHANNEL',
      targetId: 'ch-A',
    });

    expect(row.id).toBe('d-1');
    expect(prismaMock.dwellSession.findFirst).toHaveBeenCalledWith({
      where: { userId: 'u-1', type: 'CHAT_CHANNEL', targetId: 'ch-A', endedAt: null },
    });
    expect(prismaMock.dwellSession.create).toHaveBeenCalledOnce();
    expect(prismaMock.dwellSession.updateMany).not.toHaveBeenCalled();
    // $transaction은 ReadCommitted isolation 옵션으로 호출되어야 함
    expect(prismaMock.$transaction).toHaveBeenCalledOnce();
    const opts = prismaMock.$transaction.mock.calls[0]![1];
    expect(opts).toEqual({ isolationLevel: 'ReadCommitted' });
  });

  it('reopen returns existing active row (idempotent)', async () => {
    const existing = {
      id: 'd-existing',
      userId: 'u-1',
      classId: 'c-1',
      type: 'LOUNGE',
      targetId: 'class-c-1-lounge',
      startedAt: new Date(),
      endedAt: null,
      metaJson: null,
    };
    prismaMock.dwellSession.findFirst.mockResolvedValueOnce(existing);

    const row = await openDwellSession({
      userId: 'u-1',
      classId: 'c-1',
      type: 'LOUNGE',
      targetId: 'class-c-1-lounge',
    });

    expect(row).toEqual(existing);
    expect(prismaMock.dwellSession.create).not.toHaveBeenCalled();
    expect(prismaMock.dwellSession.updateMany).not.toHaveBeenCalled();
  });

  it('closeOtherTargetsOfSameType closes other targets and opens new', async () => {
    prismaMock.dwellSession.findFirst.mockResolvedValueOnce(null);
    prismaMock.dwellSession.updateMany.mockResolvedValueOnce({ count: 2 });
    prismaMock.dwellSession.create.mockResolvedValueOnce({
      id: 'd-new',
      userId: 'u-1',
      classId: 'c-1',
      type: 'CHAT_CHANNEL',
      targetId: 'ch-NEW',
      startedAt: new Date(),
      endedAt: null,
      metaJson: null,
    });

    const row = await openDwellSession({
      userId: 'u-1',
      classId: 'c-1',
      type: 'CHAT_CHANNEL',
      targetId: 'ch-NEW',
      closeOtherTargetsOfSameType: true,
    });

    expect(prismaMock.dwellSession.updateMany).toHaveBeenCalledWith({
      where: {
        userId: 'u-1',
        type: 'CHAT_CHANNEL',
        endedAt: null,
        NOT: { targetId: 'ch-NEW' },
      },
      data: { endedAt: expect.any(Date) },
    });
    expect(prismaMock.dwellSession.create).toHaveBeenCalledOnce();
    expect(row.id).toBe('d-new');
  });

  it('batch open of N rows for same type allowed when closeOtherTargets=false', async () => {
    // N=3 동시 open. 각 호출은 다른 targetId — findFirst가 null, updateMany 호출 X.
    prismaMock.dwellSession.findFirst.mockResolvedValue(null);
    let createCount = 0;
    prismaMock.dwellSession.create.mockImplementation(async () => {
      createCount += 1;
      return {
        id: `d-batch-${createCount}`,
        userId: 'u-1',
        classId: 'c-1',
        type: 'CHAT_CHANNEL',
        targetId: `ch-${createCount}`,
        startedAt: new Date(),
        endedAt: null,
        metaJson: null,
      };
    });

    const results = await Promise.all([
      openDwellSession({ userId: 'u-1', classId: 'c-1', type: 'CHAT_CHANNEL', targetId: 'ch-1' }),
      openDwellSession({ userId: 'u-1', classId: 'c-1', type: 'CHAT_CHANNEL', targetId: 'ch-2' }),
      openDwellSession({ userId: 'u-1', classId: 'c-1', type: 'CHAT_CHANNEL', targetId: 'ch-3' }),
    ]);

    expect(results).toHaveLength(3);
    expect(prismaMock.dwellSession.create).toHaveBeenCalledTimes(3);
    // closeOtherTargets=false (default) — updateMany 호출 안 함
    expect(prismaMock.dwellSession.updateMany).not.toHaveBeenCalled();
  });
});

describe('closeDwellSession', () => {
  it('close sets endedAt and merges metaJson', async () => {
    const start = new Date('2026-05-17T10:00:00Z');
    prismaMock.dwellSession.findFirst.mockResolvedValueOnce({
      id: 'd-1',
      userId: 'u-1',
      classId: 'c-1',
      type: 'VOICE_CHANNEL',
      targetId: 'ch-V',
      startedAt: start,
      endedAt: null,
      metaJson: { spawnX: 100, spawnY: 200 },
    });
    prismaMock.dwellSession.update.mockResolvedValueOnce({
      id: 'd-1',
      userId: 'u-1',
      classId: 'c-1',
      type: 'VOICE_CHANNEL',
      targetId: 'ch-V',
      startedAt: start,
      endedAt: new Date(),
      metaJson: { spawnX: 100, spawnY: 200, leaveReason: 'user_leave' },
    });

    const row = await closeDwellSession({
      userId: 'u-1',
      type: 'VOICE_CHANNEL',
      targetId: 'ch-V',
      meta: { leaveReason: 'user_leave' },
    });

    expect(row).not.toBeNull();
    expect(prismaMock.dwellSession.update).toHaveBeenCalledWith({
      where: { id: 'd-1' },
      data: {
        endedAt: expect.any(Date),
        metaJson: { spawnX: 100, spawnY: 200, leaveReason: 'user_leave' },
      },
    });
  });

  it('close no-op when row already ended (webhook 지연 케이스)', async () => {
    const alreadyClosed = {
      id: 'd-1',
      userId: 'u-1',
      classId: 'c-1',
      type: 'LOUNGE' as DwellTypeStr,
      targetId: 'class-c-1-lounge',
      startedAt: new Date('2026-05-17T10:00:00Z'),
      endedAt: new Date('2026-05-17T10:30:00Z'),
      metaJson: { cleanupReason: 'orphan_timeout' },
    };
    prismaMock.dwellSession.findFirst.mockResolvedValueOnce(alreadyClosed);

    const row = await closeDwellSession({
      userId: 'u-1',
      type: 'LOUNGE',
      targetId: 'class-c-1-lounge',
    });

    expect(row).toEqual(alreadyClosed);
    // 핵심: update 호출 안 함 (멱등)
    expect(prismaMock.dwellSession.update).not.toHaveBeenCalled();
  });
});

describe('closeAllForUser', () => {
  it('closeAllForUser closes multiple types/targets', async () => {
    prismaMock.dwellSession.findMany.mockResolvedValueOnce([
      { id: 'd-1', metaJson: null },
      { id: 'd-2', metaJson: { spawnX: 50 } },
      { id: 'd-3', metaJson: null },
    ]);
    prismaMock.dwellSession.update.mockResolvedValue({});

    const count = await closeAllForUser('u-1', 'last_socket_disconnect');

    expect(count).toBe(3);
    expect(prismaMock.dwellSession.findMany).toHaveBeenCalledWith({
      where: { userId: 'u-1', endedAt: null },
      select: { id: true, metaJson: true },
    });
    expect(prismaMock.dwellSession.update).toHaveBeenCalledTimes(3);
    // reason marker가 metaJson에 병합되었는지 확인 (호출 #2: 기존 spawnX 보존 + cleanupReason 추가)
    const call2 = prismaMock.dwellSession.update.mock.calls[1]![0];
    expect(call2.data.metaJson).toEqual({
      spawnX: 50,
      cleanupReason: 'last_socket_disconnect',
    });
  });
});

describe('cleanupOrphans', () => {
  it('cleanupOrphans caps stale endedAt=null row with reason marker', async () => {
    const now = new Date('2026-05-17T12:00:00Z');
    vi.setSystemTime(now);

    const eightHoursAgo = new Date(now.getTime() - 8 * 3600_000);
    const twentyFiveHoursAgo = new Date(now.getTime() - 25 * 3600_000);

    // type별로 findMany가 호출됨 (5번). VOICE_CHANNEL(6h cap)과 CHAT_CHANNEL(24h cap)만
    // stale row를 반환하도록 설정, 나머지는 빈 배열.
    prismaMock.dwellSession.findMany.mockImplementation(
      async ({ where }: { where: { type: string } }) => {
        if (where.type === 'VOICE_CHANNEL') {
          return [{ id: 'orph-voice', startedAt: eightHoursAgo, metaJson: null }];
        }
        if (where.type === 'CHAT_CHANNEL') {
          return [
            { id: 'orph-chat', startedAt: twentyFiveHoursAgo, metaJson: { existing: 'x' } },
          ];
        }
        return [];
      },
    );
    prismaMock.dwellSession.update.mockResolvedValue({});

    const total = await cleanupOrphans();

    expect(total).toBe(2);
    expect(prismaMock.dwellSession.update).toHaveBeenCalledTimes(2);

    // VOICE_CHANNEL: endedAt = startedAt + 6h
    const voiceCall = prismaMock.dwellSession.update.mock.calls.find(
      (c) => (c[0] as { where: { id: string } }).where.id === 'orph-voice',
    )![0] as { where: { id: string }; data: { endedAt: Date; metaJson: unknown } };
    expect(voiceCall.data.endedAt.getTime()).toBe(eightHoursAgo.getTime() + 6 * 3600_000);
    expect(voiceCall.data.metaJson).toEqual({ cleanupReason: 'orphan_timeout' });

    // CHAT_CHANNEL: endedAt = startedAt + 24h, existing meta 보존
    const chatCall = prismaMock.dwellSession.update.mock.calls.find(
      (c) => (c[0] as { where: { id: string } }).where.id === 'orph-chat',
    )![0] as { where: { id: string }; data: { endedAt: Date; metaJson: unknown } };
    expect(chatCall.data.endedAt.getTime()).toBe(twentyFiveHoursAgo.getTime() + 24 * 3600_000);
    expect(chatCall.data.metaJson).toEqual({
      existing: 'x',
      cleanupReason: 'orphan_timeout',
    });
  });
});

// 테스트 전용 타입 별칭 — @prisma/client mocked로 인해 DwellType 실값 import 불가.
type DwellTypeStr = 'CHAT_CHANNEL' | 'VOICE_CHANNEL' | 'LOUNGE' | 'DM' | 'VIDEO_LECTURE';
