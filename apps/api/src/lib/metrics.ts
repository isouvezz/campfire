import { Registry, Counter, Histogram, Gauge, collectDefaultMetrics } from 'prom-client';

export const registry = new Registry();

// Node.js 기본 메트릭 (CPU, memory, event loop 등)
collectDefaultMetrics({ register: registry });

// 커스텀 메트릭

export const socketConnectionsGauge = new Gauge({
  name: 'campfire_socket_connections_current',
  help: 'Current number of active Socket.io connections',
  registers: [registry],
});

export const chatMessagesCounter = new Counter({
  name: 'campfire_chat_messages_total',
  help: 'Total number of chat messages sent',
  labelNames: ['status'] as const,
  registers: [registry],
});

export const chatMessageLatency = new Histogram({
  name: 'campfire_chat_message_latency_ms',
  help: 'Chat message processing latency in milliseconds',
  buckets: [10, 25, 50, 100, 200, 500, 1000],
  registers: [registry],
});

export const videoParticipantsGauge = new Gauge({
  name: 'campfire_video_participants_current',
  help: 'Current number of video participants (placeholder)',
  registers: [registry],
});

// ──────────────────────────────────────────────
// 라운지 (Spatial Audio Lounge) 메트릭
// ──────────────────────────────────────────────

/**
 * 라운지 채팅 메시지 총 수 (성공/실패 분리).
 * wiring: web API route → POST /internal/lounge-event (후속 작업).
 * 현재는 정의만; poller에서 rate gauge로 보완.
 */
export const loungeMessagesCounter = new Counter({
  name: 'campfire_lounge_messages_total',
  help: '라운지 채팅 메시지 총 수 (성공/실패 분리)',
  labelNames: ['status'] as const,
  registers: [registry],
});

/**
 * 라운지 권한자 도구 사용 횟수.
 * tool label: megaphone_on | megaphone_off | area_listen | zoom_out | teleport
 * wiring: web API route → POST /internal/lounge-event (후속 작업).
 */
export const loungePowerToolUsedCounter = new Counter({
  name: 'campfire_lounge_power_tool_used_total',
  help: '라운지 권한자 도구 사용 횟수',
  labelNames: ['tool'] as const,
  registers: [registry],
});

/**
 * 라운지 LiveKit 토큰 발급 횟수 (입장 시도 count).
 * result label: success | forbidden | capacity_full | error
 * wiring: web API route → POST /internal/lounge-event (후속 작업).
 */
export const loungeTokenIssuedCounter = new Counter({
  name: 'campfire_lounge_tokens_issued_total',
  help: '라운지 LiveKit 토큰 발급 횟수 (입장 시도 count)',
  labelNames: ['result'] as const,
  registers: [registry],
});

/**
 * 현재 활성 라운지 룸 수 (참여자 1명 이상).
 * poller: apps/api/src/scheduler/lounge-metrics-poll.ts (1분마다 DB 집계).
 */
export const loungeRoomActiveGauge = new Gauge({
  name: 'campfire_lounge_active_rooms',
  help: '현재 활성 라운지 룸 수 (참여자 1명 이상) — DB 집계 기반, 1분 주기 갱신',
  registers: [registry],
});

/**
 * 라운지 룸별 현재 참여자 수.
 * label class_id별 개별 gauge.
 * poller: apps/api/src/scheduler/lounge-metrics-poll.ts (1분마다 DB 집계).
 * 참고: LiveKit RoomService 직접 조회 없이 lounge_messages 마지막 활동 기반 근사치 사용.
 */
export const loungeRoomParticipantsGauge = new Gauge({
  name: 'campfire_lounge_room_participants',
  help: '라운지 룸별 현재 참여자 수 (DB 집계 근사치, 1분 주기 갱신)',
  labelNames: ['class_id'] as const,
  registers: [registry],
});

/**
 * 라운지 채팅 메시지 분당 발생 수 (rate gauge).
 * poller: 1분마다 loungeMessage.count(createdAt > 1분전) 로 갱신.
 */
export const loungeMessagesPerMinuteGauge = new Gauge({
  name: 'campfire_lounge_messages_per_minute',
  help: '라운지 채팅 메시지 분당 발생 수 (최근 1분 DB count, 1분 주기 갱신)',
  registers: [registry],
});

// ──────────────────────────────────────────────
// 조용한 실패 알림 (silent-failure alerting)
// ──────────────────────────────────────────────

/** cron 작업 실행 종료 수 (status별). cron-registry.executeCron 단일 관문에서 inc. */
export const cronRunCounter = new Counter({
  name: 'campfire_cron_run_total',
  help: 'cron 작업 실행 종료 수 (job·status별)',
  labelNames: ['cron_job', 'status'] as const,
  registers: [registry],
});

/** 출석 파이프라인 사망 룸 (class_id별, 1=stalled). 매 probe 사이클 reset 후 stalled만 set. */
export const attendancePipelineStalledGauge = new Gauge({
  name: 'campfire_attendance_pipeline_stalled',
  help: 'LiveKit 강의 룸에 참가자가 있으나 출석(VIDEO_LECTURE) dwell이 0인 룸 (class_id별)',
  labelNames: ['class_id'] as const,
  registers: [registry],
});
