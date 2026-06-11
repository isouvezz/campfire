import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { config } from './config/env.js';
import { connectRedis } from './lib/redis.js';
import { socketAuthMiddleware, type AuthenticatedSocket } from './socket/auth.js';
import { registerChatHandlers } from './socket/chat-handler.js';
import { registerPresenceHandlers, prunePresenceSockets } from './socket/presence-handler.js';
import { registerVideoHandlers } from './socket/video-handler.js';
import { registerVoiceHandlers } from './socket/voice-handler.js';
import { registerBreakoutHandlers } from './socket/breakout-handler.js';
import { registerLectureCallHandler } from './socket/lecture-call-handler.js';
import { handleMentionPushRequest } from './lib/push/dispatch-mention-push.js';
import { registry, socketConnectionsGauge } from './lib/metrics.js';
import { initAutoMessageScheduler, syncJob } from './scheduler/auto-messages.js';
import { initLoungeChatCleanupScheduler } from './scheduler/lounge-chat-cleanup.js';
import { initLoungeMetricsPoller } from './scheduler/lounge-metrics-poll.js';
import { initCameraCaptureTrigger } from './scheduler/camera-capture-trigger.js';
import { initCaptureCleanupScheduler } from './scheduler/capture-cleanup.js';
import { initMonitorClipCleanupScheduler } from './scheduler/monitor-clip-cleanup.js';
import { initUploadOrphanCleanupScheduler } from './scheduler/upload-orphan-cleanup.js';
import { stopAllCronTasks } from './lib/cron-registry.js';
import { initVoiceParticipantSyncScheduler } from './scheduler/voice-participant-sync.js';
import { initAttendancePipelineProbe } from './scheduler/attendance-pipeline-probe.js';
import { cleanupOrphans as cleanupActivityOrphans } from './lib/activity-session.js';
import { cleanupOrphans as cleanupDwellOrphans } from './lib/dwell-session.js';
import { sweepStalePresence } from './lib/presence-heartbeat.js';
import { guardedInterval } from './lib/cron/guarded-interval.js';

const app = express();
app.use(cors({ origin: config.cors.origin, credentials: true }));
app.use(express.json());

// Rate limiting — 일반 API: 100req/분, 소켓 서버는 별도
app.use(rateLimit({
  windowMs: 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many requests' } },
}));

// Health check (DB + Redis)
app.get('/health', async (_req, res) => {
  try {
    const { prisma } = await import('./lib/prisma.js');
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  } catch {
    res.status(503).json({ status: 'error', timestamp: new Date().toISOString() });
  }
});

// Prometheus metrics
app.get('/metrics', async (_req, res) => {
  res.set('Content-Type', registry.contentType);
  res.end(await registry.metrics());
});

// Internal scheduler sync — web에서 AutoMessage CRUD 후 호출
// x-internal-token 헤더로 인증. token 미설정 시 endpoint 비활성화 (배포 안전장치).
app.post('/internal/scheduler/sync', express.json(), async (req, res) => {
  if (!config.internalToken) {
    res.status(503).json({ error: 'internal-token-not-configured' });
    return;
  }
  if (req.headers['x-internal-token'] !== config.internalToken) {
    res.status(401).json({ error: 'invalid-token' });
    return;
  }
  const id = (req.body as { autoMessageId?: unknown })?.autoMessageId;
  if (typeof id !== 'string') {
    res.status(400).json({ error: 'autoMessageId required' });
    return;
  }
  try {
    const result = await syncJob(id, io);
    res.json({ autoMessageId: id, status: result });
  } catch (err) {
    console.error('[scheduler] sync failed:', err);
    res.status(500).json({ error: 'sync-failed' });
  }
});

// Internal cron trigger — apps/web admin UI에서 호출.
// x-internal-token 헤더 인증.
app.post('/internal/cron/trigger', express.json(), async (req, res) => {
  if (!config.internalToken) {
    res.status(503).json({ error: 'internal-token-not-configured' });
    return;
  }
  if (req.headers['x-internal-token'] !== config.internalToken) {
    res.status(401).json({ error: 'invalid-token' });
    return;
  }
  const name = (req.body as { name?: unknown })?.name;
  if (typeof name !== 'string') {
    res.status(400).json({ error: 'name required' });
    return;
  }
  try {
    const { executeCron } = await import('./lib/cron-registry.js');
    await executeCron(name, 'MANUAL');
    res.json({ name, status: 'triggered' });
  } catch (err) {
    console.error('[cron-trigger] failed:', err);
    res.status(500).json({ error: 'trigger-failed' });
  }
});

const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: config.cors.origin,
    credentials: true,
  },
  connectionStateRecovery: {},
});

// 대상 사용자의 실시간 소켓 접속 여부 — web의 모니터 클립 요청 라이브니스 체크용(읽기 전용).
// presence 하트비트(최대 90초 stale)와 달리 현재 user:<id> 룸의 소켓을 즉시 조회한다.
app.get('/internal/presence/:userId', async (req, res) => {
  if (!config.internalToken) { res.status(503).json({ error: 'internal-token-not-configured' }); return; }
  if (req.headers['x-internal-token'] !== config.internalToken) { res.status(401).json({ error: 'invalid-token' }); return; }
  const userId = req.params.userId;
  try {
    const sockets = await io.in(`user:${userId}`).fetchSockets();
    res.json({ online: sockets.length > 0 });
  } catch (err) {
    console.error('[presence] fetchSockets failed:', err);
    res.status(500).json({ error: 'presence-check-failed' });
  }
});

async function start(): Promise<void> {
  // Redis 연결 (실패해도 서버는 시작 — 단일 노드 폴백)
  try {
    const { pub, sub } = await connectRedis();
    io.adapter(createAdapter(pub, sub));
    // eslint-disable-next-line no-console
    console.log('[api] redis adapter connected');
  } catch (err) {
    console.error('[api] redis connection failed, running without adapter:', err);
  }

  // 크로스 프로세스 푸시 — web(REST 메시지 경로)은 별도 프로세스라 FCM/APNS를 직접 못 보낸다.
  // serverSideEmit('push:request')을 redis 어댑터로 받아 여기(api)서 발송. (api는 스케줄러
  // 싱글톤 제약으로 단일 노드라 중복 발송 없음.) 어댑터 미연결 시엔 전달 자체가 안 와 무해.
  io.on('push:request', (payload: unknown) => {
    void handleMentionPushRequest(payload).catch((e) => console.error('[push:request] failed', e));
  });

  // Socket.io 인증
  io.use(socketAuthMiddleware);

  // Socket.io 연결
  io.on('connection', (socket) => {
    const authedSocket = socket as AuthenticatedSocket;
    socketConnectionsGauge.inc();
    // eslint-disable-next-line no-console
    console.log(`[socket] connected: ${authedSocket.user.name} (${authedSocket.user.id})`);

    // 사용자별 룸에 join (1:1 알림용 — 채널 초대, 채널 생성 등)
    authedSocket.join(`user:${authedSocket.user.id}`);

    // 서버 주도 구독 — 접근 가능한 모든 채널·DM room에 auto-join.
    // 클라 join 보강에 의존하던 구조적 결함(reconnect·DM 실시간 누락) 해결.
    // 주의: socket.join(room 구독)만 추가 — dwell/activity 등 활동 데이터는 일절 건드리지 않음.
    void (async () => {
      try {
        const { prisma } = await import('./lib/prisma.js');
        const { resolveSubscribedChannelIds } = await import('./socket/subscription.js');
        const { canAccessChannelContent } = await import('@campfire/shared');
        const { isDmParticipant } = await import('./lib/dm-name.js');
        const ids = await resolveSubscribedChannelIds(
          prisma,
          authedSocket.user.id,
          authedSocket.user.role,
          canAccessChannelContent,
          isDmParticipant,
        );
        for (const id of ids) authedSocket.join(`channel:${id}`);
      } catch (err) {
        console.error('[socket] auto-join failed:', err);
      }
    })();

    registerChatHandlers(io, authedSocket);
    registerPresenceHandlers(io, authedSocket);
    registerVideoHandlers(io, authedSocket);
    registerVoiceHandlers(io, authedSocket);
    registerBreakoutHandlers(io, authedSocket);
    registerLectureCallHandler(io, authedSocket);

    socket.on('disconnect', (reason) => {
      socketConnectionsGauge.dec();
      // eslint-disable-next-line no-console
      console.log(`[socket] disconnected: ${authedSocket.user.name} (${reason})`);
    });
  });

  // 자동 메시지 cron 스케줄러 초기화 — DB의 enabled=true AutoMessage를 모두 등록
  try {
    await initAutoMessageScheduler(io);
  } catch (err) {
    console.error('[scheduler] init failed:', err);
    // 스케줄러 실패해도 서버 자체는 가동 — 채팅·화상은 정상 동작
  }

  // 라운지 채팅 30일 cleanup cron — 매일 03:00 KST
  try {
    await initLoungeChatCleanupScheduler();
  } catch (err) {
    console.error('[lounge-cleanup] init failed:', err);
  }

  // 라운지 Prometheus 메트릭 poller — 1분마다 DB 집계
  try {
    await initLoungeMetricsPoller();
  } catch (err) {
    console.error('[lounge-metrics] init failed:', err);
  }

  // 카메라 자동 캡쳐 trigger — 매 10분 KST 06:00-23:50, 클래스별 스케줄 평가
  try {
    await initCameraCaptureTrigger(io);
  } catch (err) {
    console.error('[camera-capture] init failed:', err);
  }

  // 카메라 캡쳐 6개월 보관 정리 — 매일 03:30 KST (lounge-cleanup 03:00 직후)
  try {
    await initCaptureCleanupScheduler();
  } catch (err) {
    console.error('[capture-cleanup] init failed:', err);
  }

  // 모니터 클립 90일 보관 정리 — 매일 03:40 KST (capture-cleanup 03:30 직후)
  try {
    await initMonitorClipCleanupScheduler();
  } catch (err) {
    console.error('[monitor-clip-cleanup] init failed:', err);
  }

  // OCI uploads bucket orphan 객체 정리 — 매일 04:30 KST (capture-cleanup 03:30 직후)
  try {
    await initUploadOrphanCleanupScheduler();
  } catch (err) {
    console.error('[upload-orphan-cleanup] init failed:', err);
  }

  // 음성 채널 voiceParticipant ↔ LiveKit 정합 — 5분마다 orphan row cleanup
  try {
    await initVoiceParticipantSyncScheduler();
  } catch (err) {
    console.error('[voice-participant-sync] init failed:', err);
  }

  // 출석 파이프라인 사망 감지 — 5분마다 probe
  try {
    await initAttendancePipelineProbe();
  } catch (err) {
    console.error('[attendance-probe] init failed:', err);
  }

  // 활동 세션 orphan cleanup — Phase 1 (class 단위)
  try {
    await cleanupActivityOrphans();
  } catch (err) {
    console.error('[activity-session] cleanupOrphans failed:', err);
  }

  // 통합 dwell orphan cleanup — Phase 4a (type별 MAX_AGE_BY_TYPE)
  try {
    await cleanupDwellOrphans();
  } catch (err) {
    console.error('[dwell-session] cleanupOrphans failed:', err);
  }

  // Phase 4a cron — heartbeat sweep (60s) + dwell cleanup (5m).
  // guardedInterval은 같은 tick의 이전 실행이 끝나기 전에 다음 tick 호출되면 skip.
  const stopHeartbeatSweep = guardedInterval('heartbeat-sweep', 60_000, async () => {
    await sweepStalePresence();
  });
  // 죽은 소켓 슬롯(disconnect 누락 좀비)을 주기적으로 제거해 online-wins 고착을 방지.
  const stopPresencePrune = guardedInterval('presence-socket-prune', 30_000, async () => {
    await prunePresenceSockets(io);
  });
  const stopDwellCleanup = guardedInterval('dwell-cleanup', 5 * 60_000, async () => {
    await cleanupDwellOrphans();
  });
  // ActivitySession도 주기 cleanup (이전엔 startup 1회뿐 → orphan 누적).
  const stopActivityCleanup = guardedInterval('activity-cleanup', 5 * 60_000, async () => {
    await cleanupActivityOrphans();
  });

  const shutdown = (signal: string): void => {
    // eslint-disable-next-line no-console
    console.log(`[api] received ${signal}, shutting down`);
    stopHeartbeatSweep();
    stopPresencePrune();
    stopDwellCleanup();
    stopActivityCleanup();
    stopAllCronTasks(); // node-cron 작업도 정지 — 종료 중 tick 발화 방지
    httpServer.close(() => process.exit(0));
    // close가 hang하면 5s 후 강제 종료
    setTimeout(() => process.exit(0), 5_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (err) => console.error('[api] unhandledRejection', err));
  process.on('uncaughtException', (err) => console.error('[api] uncaughtException', err));

  httpServer.listen(config.port, () => {
    // eslint-disable-next-line no-console
    console.log(`[api] listening on :${config.port}`);
  });
}

start().catch((err) => {
  console.error('[api] failed to start:', err);
  process.exit(1);
});
