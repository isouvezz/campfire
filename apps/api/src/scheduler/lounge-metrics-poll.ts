import cron from 'node-cron';
import { prisma } from '../lib/prisma.js';
import {
  loungeRoomActiveGauge,
  loungeRoomParticipantsGauge,
  loungeMessagesPerMinuteGauge,
} from '../lib/metrics.js';

/**
 * 라운지 Prometheus 메트릭 polling 스케줄러.
 *
 * 1분마다 실행:
 *  1. 지난 1분간 라운지 메시지 수 → loungeMessagesPerMinuteGauge
 *  2. 최근 5분 이내 메시지가 있는 클래스 수 → loungeRoomActiveGauge (활성 룸 근사치)
 *  3. 클래스별 최근 5분 활동 참여자 수 → loungeRoomParticipantsGauge
 *
 * 참고: LiveKit RoomService를 직접 호출하지 않고 DB 집계 기반으로 운영.
 *   - 정확한 실시간 참여자 수는 web app의 lounge-roster endpoint 참조.
 *   - 관측 목적(트렌드·이상 감지)에는 1분 lag의 DB 수치로 충분.
 *
 * Counter 메트릭(loungeMessagesCounter, loungePowerToolUsedCounter, loungeTokenIssuedCounter)은
 * 현재 정의만 존재 — web API route → POST /internal/lounge-event wiring 후속 작업에서 완성.
 */
export function initLoungeMetricsPoller(): void {
  cron.schedule('*/1 * * * *', () => { void poll(); }, {
    timezone: 'UTC',
  });
  // eslint-disable-next-line no-console
  console.log('[lounge-metrics] poller scheduled every 1 minute');
}

export async function poll(): Promise<void> {
  try {
    const now = new Date();
    const oneMinAgo = new Date(now.getTime() - 60 * 1000);
    const fiveMinAgo = new Date(now.getTime() - 5 * 60 * 1000);

    // 1. 지난 1분간 전체 라운지 메시지 수
    const messagesLastMinute = await prisma.loungeMessage.count({
      where: { createdAt: { gt: oneMinAgo } },
    });
    loungeMessagesPerMinuteGauge.set(messagesLastMinute);

    // 2. 최근 5분 이내 메시지가 있는 클래스 집계 (= 활성 룸 근사치)
    //    GroupBy 대신 findMany distinct classId로 집계
    const recentMessages = await prisma.loungeMessage.findMany({
      where: {
        createdAt: { gt: fiveMinAgo },
        deletedAt: null,
      },
      select: { classId: true, userId: true },
    });

    // classId → distinct userId count
    const classUserMap = new Map<string, Set<string>>();
    for (const { classId, userId } of recentMessages) {
      if (!classUserMap.has(classId)) classUserMap.set(classId, new Set());
      classUserMap.get(classId)!.add(userId);
    }

    const activeRoomCount = classUserMap.size;
    loungeRoomActiveGauge.set(activeRoomCount);

    // 3. 클래스별 참여자 수 gauge 갱신
    //    먼저 이전 label 값을 reset (더 이상 활성 아닌 룸 제거)
    loungeRoomParticipantsGauge.reset();
    for (const [classId, users] of classUserMap) {
      loungeRoomParticipantsGauge.set({ class_id: classId }, users.size);
    }
  } catch (err) {
    // polling 실패는 로그만 — 다음 tick에 재시도
    console.error('[lounge-metrics] poll failed:', err);
  }
}
