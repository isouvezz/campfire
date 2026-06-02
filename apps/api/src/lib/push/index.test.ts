import { describe, it, expect, beforeEach, vi } from 'vitest';

// prisma + send 모킹(hoisted) — presence-heartbeat.test.ts 패턴.
const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    deviceToken: { findMany: vi.fn(), deleteMany: vi.fn() },
    user: { findMany: vi.fn() },
  },
}));
vi.mock('../prisma.js', () => ({ prisma: prismaMock }));

const { sendFcmMock, sendApnsMock } = vi.hoisted(() => ({
  sendFcmMock: vi.fn(),
  sendApnsMock: vi.fn(),
}));
vi.mock('./send.js', () => ({ sendFcm: sendFcmMock, sendApns: sendApnsMock }));

import { sendPushToUsers, sendPushToUser } from './index.js';

const payload = { title: 't', body: 'b', data: { url: '/x' } };

beforeEach(() => {
  vi.clearAllMocks();
  sendFcmMock.mockResolvedValue([]);
  sendApnsMock.mockResolvedValue([]);
  prismaMock.deviceToken.deleteMany.mockResolvedValue({ count: 0 });
  prismaMock.user.findMany.mockResolvedValue([]); // 기본: DND 유저 없음
});

describe('sendPushToUsers (배치)', () => {
  it('H2: 토큰을 userId in [...] 으로 1회만 조회', async () => {
    prismaMock.deviceToken.findMany.mockResolvedValue([
      { userId: 'u1', token: 'ios1', platform: 'IOS' },
      { userId: 'u2', token: 'and2', platform: 'ANDROID' },
    ]);
    await sendPushToUsers(['u1', 'u2', 'u3'], payload);
    expect(prismaMock.deviceToken.findMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.deviceToken.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: { in: ['u1', 'u2', 'u3'] } } }),
    );
  });

  it('M1: 유저별 badge(미지정 유저는 기본 1) + 플랫폼별 분리', async () => {
    prismaMock.deviceToken.findMany.mockResolvedValue([
      { userId: 'u1', token: 'ios1', platform: 'IOS' },
      { userId: 'u2', token: 'and2', platform: 'ANDROID' },
    ]);
    await sendPushToUsers(['u1', 'u2'], payload, new Map([['u1', 5]]));
    expect(sendApnsMock).toHaveBeenCalledWith(['ios1'], payload, 5); // u1: 미읽음 5
    expect(sendFcmMock).toHaveBeenCalledWith(['and2'], payload, 1); // u2: 기본 1
  });

  it('무효 토큰은 정리(deleteMany)', async () => {
    prismaMock.deviceToken.findMany.mockResolvedValue([
      { userId: 'u1', token: 'badios', platform: 'IOS' },
    ]);
    sendApnsMock.mockResolvedValue(['badios']);
    await sendPushToUsers(['u1'], payload);
    expect(prismaMock.deviceToken.deleteMany).toHaveBeenCalledWith({ where: { token: { in: ['badios'] } } });
  });

  it('수신자 0 → 조회/발송 없음', async () => {
    await sendPushToUsers([], payload);
    expect(prismaMock.deviceToken.findMany).not.toHaveBeenCalled();
  });

  it('토큰 0 → 발송/정리 없음', async () => {
    prismaMock.deviceToken.findMany.mockResolvedValue([]);
    await sendPushToUsers(['u1'], payload);
    expect(sendApnsMock).not.toHaveBeenCalled();
    expect(sendFcmMock).not.toHaveBeenCalled();
    expect(prismaMock.deviceToken.deleteMany).not.toHaveBeenCalled();
  });

  it('DND(방해금지) 유저는 푸시 발송 제외, 토큰 조회도 비-DND만', async () => {
    prismaMock.user.findMany.mockResolvedValue([{ id: 'u2' }]); // u2는 DND
    prismaMock.deviceToken.findMany.mockResolvedValue([
      { userId: 'u1', token: 'ios1', platform: 'IOS' },
    ]);
    await sendPushToUsers(['u1', 'u2'], payload);
    // DND 조회는 원래 수신자 전체로
    expect(prismaMock.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: ['u1', 'u2'] }, status: 'DND' } }),
    );
    // 토큰 조회는 DND(u2) 제외한 u1만
    expect(prismaMock.deviceToken.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: { in: ['u1'] } } }),
    );
    expect(sendApnsMock).toHaveBeenCalledWith(['ios1'], payload, 1);
  });

  it('수신자 전원 DND → 토큰 조회·발송 없음', async () => {
    prismaMock.user.findMany.mockResolvedValue([{ id: 'u1' }, { id: 'u2' }]);
    await sendPushToUsers(['u1', 'u2'], payload);
    expect(prismaMock.deviceToken.findMany).not.toHaveBeenCalled();
    expect(sendApnsMock).not.toHaveBeenCalled();
    expect(sendFcmMock).not.toHaveBeenCalled();
  });

  it('sendPushToUser는 배치 함수에 위임', async () => {
    prismaMock.deviceToken.findMany.mockResolvedValue([
      { userId: 'u1', token: 'ios1', platform: 'IOS' },
    ]);
    await sendPushToUser('u1', payload, 3);
    expect(prismaMock.deviceToken.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: { in: ['u1'] } } }),
    );
    expect(sendApnsMock).toHaveBeenCalledWith(['ios1'], payload, 3);
  });
});
