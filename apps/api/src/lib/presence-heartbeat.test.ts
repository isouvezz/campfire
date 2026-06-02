import { describe, it, expect, beforeEach, vi } from 'vitest';

// Prisma mock (dwell-session.test.ts와 동일한 hoisted 패턴).
// $queryRaw은 tagged template로 호출되므로 (...args: unknown[]) 시그니처로 받아 첫 인수로
// strings array, 나머지를 values로 전달받는다. 본 테스트는 반환 row 형태만 검증한다.
const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    user: {
      update: vi.fn(),
    },
    $queryRaw: vi.fn(),
  },
}));

vi.mock('./prisma.js', () => ({
  prisma: prismaMock,
}));

// @prisma/client는 PrismaClientKnownRequestError만 import한다. 무거운 enum/Prisma namespace
// 전체를 가져오지 않도록 최소 stub.
vi.mock('@prisma/client', async () => {
  class PrismaClientKnownRequestError extends Error {
    code: string;
    constructor(msg: string, opts: { code: string }) {
      super(msg);
      this.code = opts.code;
    }
  }
  return {
    Prisma: { PrismaClientKnownRequestError },
  };
});

// closeAllForUser mock — dwell-session 모듈은 통합 검증, 본 테스트는 호출 인수 확인.
const { closeAllForUserMock } = vi.hoisted(() => ({
  closeAllForUserMock: vi.fn<(userId: string, reason?: string) => Promise<number>>(),
}));

vi.mock('./dwell-session.js', () => ({
  closeAllForUser: closeAllForUserMock,
}));

import {
  recordHeartbeat,
  sweepStalePresence,
  HEARTBEAT_TIMEOUT_MS,
} from './presence-heartbeat.js';
import { Prisma } from '@prisma/client';

beforeEach(() => {
  prismaMock.user.update.mockReset();
  prismaMock.$queryRaw.mockReset();
  closeAllForUserMock.mockReset();
});

describe('recordHeartbeat', () => {
  it('updates lastHeartbeatAt', async () => {
    prismaMock.user.update.mockResolvedValueOnce({ id: 'u-1' });

    await recordHeartbeat('u-1');

    expect(prismaMock.user.update).toHaveBeenCalledOnce();
    const arg = prismaMock.user.update.mock.calls[0]![0] as {
      where: { id: string };
      data: { lastHeartbeatAt: Date };
    };
    expect(arg.where).toEqual({ id: 'u-1' });
    expect(arg.data.lastHeartbeatAt).toBeInstanceOf(Date);
  });

  it('swallows P2025 (user not found) without throwing', async () => {
    const notFound = new Prisma.PrismaClientKnownRequestError('not found', {
      code: 'P2025',
    } as never);
    prismaMock.user.update.mockRejectedValueOnce(notFound);

    await expect(recordHeartbeat('u-missing')).resolves.toBeUndefined();
  });
});

describe('sweepStalePresence', () => {
  it('transitions stale ONLINE users to OFFLINE', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([{ id: 'u-1' }, { id: 'u-2' }]);
    closeAllForUserMock.mockResolvedValue(0);

    const result = await sweepStalePresence();

    expect(result.transitioned).toBe(2);
    expect(prismaMock.$queryRaw).toHaveBeenCalledOnce();
    // SQL 내에 핵심 절이 포함되었는지 확인 (tagged template의 strings 첫 chunk를 검사).
    const callArgs = prismaMock.$queryRaw.mock.calls[0]!;
    const sqlChunks = (callArgs[0] as TemplateStringsArray | string[]).join(' ');
    expect(sqlChunks).toMatch(/UPDATE "users"/);
    expect(sqlChunks).toMatch(/'OFFLINE'/);
    expect(sqlChunks).toMatch(/RETURNING "id"/);
    // template parameter로 HEARTBEAT_TIMEOUT_MS가 그대로 전달되었는지.
    expect(callArgs.slice(1)).toContain(HEARTBEAT_TIMEOUT_MS);
  });

  it('ONLINE/IDLE만 전환하고 DND/INVISIBLE은 보존 (WHERE status IN (ONLINE, IDLE))', async () => {
    // sweep 쿼리는 RETURNING으로 갱신된 row만 반환. 대상 외(이미 OFFLINE/DND/INVISIBLE)는 빈 배열.
    prismaMock.$queryRaw.mockResolvedValueOnce([]);

    const result = await sweepStalePresence();

    expect(result.transitioned).toBe(0);
    expect(result.closedDwells).toBe(0);
    expect(closeAllForUserMock).not.toHaveBeenCalled();
    // WHERE 절이 ONLINE/IDLE로만 한정되어 DND/INVISIBLE을 건드리지 않음을 보장.
    const sqlChunks = (
      prismaMock.$queryRaw.mock.calls[0]![0] as TemplateStringsArray | string[]
    ).join(' ');
    expect(sqlChunks).toMatch(/status"?\s+IN\s*\(\s*'ONLINE'/i);
    expect(sqlChunks).toMatch(/'IDLE'/);
    // DND는 전환 대상에서 제외(오프라인 푸시 억제용 보존) + 구 <> OFFLINE 패턴 미사용.
    expect(sqlChunks).not.toMatch(/'DND'/);
    expect(sqlChunks).not.toMatch(/<>\s*'OFFLINE'/);
  });

  it('skips users with recent heartbeat (rely on SQL WHERE last_heartbeat_at)', async () => {
    // recent heartbeat → cutoff보다 이후 → SQL WHERE에서 제외 → RETURNING 비어있음.
    prismaMock.$queryRaw.mockResolvedValueOnce([]);

    const result = await sweepStalePresence();

    expect(result.transitioned).toBe(0);
    expect(closeAllForUserMock).not.toHaveBeenCalled();
    const sqlChunks = (
      prismaMock.$queryRaw.mock.calls[0]![0] as TemplateStringsArray | string[]
    ).join(' ');
    expect(sqlChunks).toMatch(/last_heartbeat_at.*<.*NOW\(\)/s);
  });

  it('closes all dwell sessions on timeout', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([{ id: 'u-a' }, { id: 'u-b' }, { id: 'u-c' }]);
    closeAllForUserMock
      .mockResolvedValueOnce(2) // u-a: 2 dwells closed
      .mockResolvedValueOnce(0) // u-b: nothing open
      .mockResolvedValueOnce(1); // u-c: 1 dwell closed

    const result = await sweepStalePresence();

    expect(result.transitioned).toBe(3);
    expect(result.closedDwells).toBe(3);
    expect(closeAllForUserMock).toHaveBeenCalledTimes(3);
    expect(closeAllForUserMock).toHaveBeenNthCalledWith(1, 'u-a', 'heartbeat_timeout');
    expect(closeAllForUserMock).toHaveBeenNthCalledWith(2, 'u-b', 'heartbeat_timeout');
    expect(closeAllForUserMock).toHaveBeenNthCalledWith(3, 'u-c', 'heartbeat_timeout');
  });
});
