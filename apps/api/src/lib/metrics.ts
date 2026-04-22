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
