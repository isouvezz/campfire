import { CaptureScheduleSchema, isCaptureActiveNow } from './camera-capture-schedule';

/**
 * 클래스가 녹화 시간창을 설정했고 지금이 그 창 "밖"인지.
 * - 스케줄이 유효한 비어있지 않은 규칙 배열일 때만 판정. 그 외(빈 배열/깨진 데이터)는 false.
 * - true면: 시작 게이팅에서 녹화 시작 생략, 자동 종료 크론에서 stopEgress 대상.
 * 공휴일은 미적용(녹화는 공휴일에도 함) → excludeHolidays=false.
 */
export function isOutsideRecordingWindow(schedule: unknown, nowUtc: Date): boolean {
  const parsed = CaptureScheduleSchema.safeParse(schedule);
  if (!parsed.success || parsed.data.length === 0) return false;
  return !isCaptureActiveNow(parsed.data, false, [], nowUtc);
}
