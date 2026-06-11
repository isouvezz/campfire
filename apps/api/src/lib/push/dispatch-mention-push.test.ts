import { describe, it, expect, beforeEach, vi } from 'vitest';

// prisma + sendPushToUsers 모킹 — index.test.ts 패턴. mergeAllSubscribers/excludeMutedRecipients/
// buildPushPayload는 순수 함수라 실제 실행.
const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    channelNotificationSetting: { findMany: vi.fn() },
    userBlock: { findMany: vi.fn() },
    notification: { groupBy: vi.fn() },
    enrollment: { findMany: vi.fn() },
  },
}));
vi.mock('../prisma.js', () => ({ prisma: prismaMock }));

const { sendPushToUsersMock } = vi.hoisted(() => ({ sendPushToUsersMock: vi.fn() }));
vi.mock('./index.js', () => ({ sendPushToUsers: sendPushToUsersMock }));

import { dispatchMentionPush, handleMentionPushRequest } from './dispatch-mention-push.js';

const base = {
  channelId: 'c1',
  senderId: 's1',
  senderName: '홍길동',
  content: '안녕',
  classId: 'class1',
  isDirectMessage: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  sendPushToUsersMock.mockResolvedValue(undefined);
  // level별 분기: ALL 구독자 / NONE 끄기
  prismaMock.channelNotificationSetting.findMany.mockImplementation(
    ({ where }: { where: { level?: string } }) => {
      if (where.level === 'ALL') return Promise.resolve([]);
      if (where.level === 'NONE') return Promise.resolve([]);
      return Promise.resolve([]);
    },
  );
  prismaMock.userBlock.findMany.mockResolvedValue([]);
  prismaMock.notification.groupBy.mockResolvedValue([]);
  // 기본: ALL-구독자 enrollment 재확인 시 전원 등록된 것으로 echo(기존 동작 보존).
  prismaMock.enrollment.findMany.mockImplementation(
    ({ where }: { where: { userId?: { in?: string[] } } }) =>
      Promise.resolve((where.userId?.in ?? []).map((userId) => ({ userId }))),
  );
});

describe('dispatchMentionPush', () => {
  it('멘션 수신자에게 mentioned:true 제목 + 유저별 뱃지로 발송', async () => {
    prismaMock.notification.groupBy.mockResolvedValue([{ userId: 'u1', _count: { _all: 3 } }]);
    await dispatchMentionPush({ ...base, mentionRecipientIds: ['u1', 'u2'] });
    expect(sendPushToUsersMock).toHaveBeenCalledTimes(1);
    const [ids, payload, badges] = sendPushToUsersMock.mock.calls[0]!;
    expect(ids).toEqual(['u1', 'u2']);
    expect(payload.title).toBe('홍길동님이 회원님을 멘션했습니다');
    expect(badges.get('u1')).toBe(3);
  });

  it('ALL 전용 구독자(멘션 아님)는 별도 그룹·mentioned:false 제목으로 발송', async () => {
    prismaMock.channelNotificationSetting.findMany.mockImplementation(
      ({ where }: { where: { level?: string } }) =>
        Promise.resolve(where.level === 'ALL' ? [{ userId: 'sub1' }] : []),
    );
    await dispatchMentionPush({ ...base, mentionRecipientIds: ['u1'] });
    expect(sendPushToUsersMock).toHaveBeenCalledTimes(2);
    const mentionCall = sendPushToUsersMock.mock.calls.find((c) => c[0].includes('u1'))!;
    const allCall = sendPushToUsersMock.mock.calls.find((c) => c[0].includes('sub1'))!;
    expect(mentionCall[1].title).toBe('홍길동님이 회원님을 멘션했습니다');
    expect(allCall[1].title).toBe('홍길동님의 메시지');
  });

  it('skipAllSubscribers=true면 ALL-구독자 푸시 생략 — 멘션 대상만 발송(스레드 답글)', async () => {
    // ALL 구독자가 있어도 skip 플래그면 조회/발송하지 않는다.
    prismaMock.channelNotificationSetting.findMany.mockImplementation(
      ({ where }: { where: { level?: string } }) =>
        Promise.resolve(where.level === 'ALL' ? [{ userId: 'sub1' }] : []),
    );
    await dispatchMentionPush({ ...base, mentionRecipientIds: ['u1'], skipAllSubscribers: true });
    expect(sendPushToUsersMock).toHaveBeenCalledTimes(1);
    const [ids, payload] = sendPushToUsersMock.mock.calls[0]!;
    expect(ids).toEqual(['u1']); // sub1(ALL 구독자) 제외
    expect(payload.title).toBe('홍길동님이 회원님을 멘션했습니다');
    // ALL-level 구독자 조회 자체를 하지 않음
    const allQueried = prismaMock.channelNotificationSetting.findMany.mock.calls.some(
      (c) => (c[0] as { where: { level?: string } }).where.level === 'ALL',
    );
    expect(allQueried).toBe(false);
  });

  it('extraRecipientIds(공지 브로드캐스트 일반 수신자)는 mentioned:false 제목으로 발송', async () => {
    await dispatchMentionPush({ ...base, mentionRecipientIds: [], extraRecipientIds: ['m1', 'm2'] });
    expect(sendPushToUsersMock).toHaveBeenCalledTimes(1);
    const [ids, payload] = sendPushToUsersMock.mock.calls[0]!;
    expect(ids.sort()).toEqual(['m1', 'm2']);
    expect(payload.title).toBe('홍길동님의 메시지'); // 멘션 아님 → 일반 제목
  });

  it('extraRecipientIds도 차단/발신자 제외 필터 적용', async () => {
    prismaMock.userBlock.findMany.mockResolvedValue([{ blockerId: 'm2' }]);
    await dispatchMentionPush({ ...base, mentionRecipientIds: [], extraRecipientIds: ['m1', 'm2', 's1'] });
    expect(sendPushToUsersMock).toHaveBeenCalledTimes(1);
    expect(sendPushToUsersMock.mock.calls[0]![0]).toEqual(['m1']); // m2 차단, s1=발신자 제외
  });

  it('발신자를 차단한 수신자는 제외', async () => {
    prismaMock.userBlock.findMany.mockResolvedValue([{ blockerId: 'u2' }]);
    await dispatchMentionPush({ ...base, mentionRecipientIds: ['u1', 'u2'] });
    expect(sendPushToUsersMock).toHaveBeenCalledTimes(1);
    expect(sendPushToUsersMock.mock.calls[0]![0]).toEqual(['u1']);
  });

  it('채널 끄기(NONE) 수신자는 제외', async () => {
    prismaMock.channelNotificationSetting.findMany.mockImplementation(
      ({ where }: { where: { level?: string } }) =>
        Promise.resolve(where.level === 'NONE' ? [{ userId: 'u2' }] : []),
    );
    await dispatchMentionPush({ ...base, mentionRecipientIds: ['u1', 'u2'] });
    expect(sendPushToUsersMock.mock.calls[0]![0]).toEqual(['u1']);
  });

  it('수신자 0(멘션·ALL 구독 모두 없음) → 발송 없음', async () => {
    await dispatchMentionPush({ ...base, mentionRecipientIds: [] });
    expect(sendPushToUsersMock).not.toHaveBeenCalled();
  });

  it('클래스에서 빠진 ALL 구독자(enrollment 없음)는 푸시 제외(접근권 재확인)', async () => {
    prismaMock.channelNotificationSetting.findMany.mockImplementation(
      ({ where }: { where: { level?: string } }) =>
        Promise.resolve(where.level === 'ALL' ? [{ userId: 'gone' }] : []),
    );
    prismaMock.enrollment.findMany.mockResolvedValue([]); // 클래스 미등록 — 접근권 없음
    await dispatchMentionPush({ ...base, mentionRecipientIds: ['u1'] });
    const pushedIds = sendPushToUsersMock.mock.calls.flatMap((c) => c[0] as string[]);
    expect(pushedIds).toContain('u1');       // 멘션 수신자는 그대로
    expect(pushedIds).not.toContain('gone'); // 빠진 ALL 구독자는 제외
  });
});

describe('handleMentionPushRequest (web→api 위임 검증)', () => {
  it('정상 페이로드 → 발송 위임', async () => {
    await handleMentionPushRequest({ ...base, mentionRecipientIds: ['u1'] });
    expect(sendPushToUsersMock).toHaveBeenCalledTimes(1);
  });

  it('필드 누락/타입 오류 페이로드 → 무시(발송 없음)', async () => {
    await handleMentionPushRequest({ channelId: 'c1' }); // 나머지 필드 누락
    await handleMentionPushRequest(null);
    await handleMentionPushRequest({ ...base, mentionRecipientIds: 'nope' }); // 배열 아님
    expect(sendPushToUsersMock).not.toHaveBeenCalled();
  });

  it('수신자 상한 초과 페이로드 → 무시(대량 쿼리/발송 차단)', async () => {
    const huge = Array.from({ length: 2001 }, (_, i) => `u${i}`);
    await handleMentionPushRequest({ ...base, mentionRecipientIds: huge });
    expect(sendPushToUsersMock).not.toHaveBeenCalled();
  });
});
