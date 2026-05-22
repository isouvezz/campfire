import type { Server } from 'socket.io';
import { RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import { prisma } from '../lib/prisma.js';
import { registerCron } from '../lib/cron-registry.js';
import { aggregateCameraByUser, shouldAlert, offMinutes, type ParticipantCamera } from '../lib/camera-aggregate.js';
import { notifyCameraOff } from '../lib/camera-alert-notify.js';

/**
 * 강의 카메라 상태 모니터 — 1분 폴링.
 *
 * enabled=true인 CameraAlertConfig 클래스만 대상. 각 클래스 강의룸 `class-{classId}`의
 * listParticipants로 카메라 ON/OFF를 userId별 집계(멀티디바이스: 하나라도 ON→ON)하고,
 * CameraState 전이를 갱신. 임계 초과 시 매니저 봇DM+알림 + 당사자 넛지(socket) 1회.
 *
 * webhook 대신 폴링인 이유: track_muted/unmuted는 표준 webhook 이벤트가 아니라
 * 카메라 mute-only 끔을 놓침. 폴링이 권위 소스 + 멀티디바이스 집계·임계 타이밍에 자연스러움.
 *
 * spec: docs/superpowers/specs/2026-05-22-camera-status-monitoring.md
 */
export async function initCameraStateMonitor(io: Server): Promise<void> {
  await registerCron({
    name: 'camera-state-monitor',
    expression: '* * * * *',
    description: '강의 카메라 상태 폴링 + 미점등 알림 (1분 주기)',
    fn: () => runCameraMonitor(io),
  });
  // eslint-disable-next-line no-console
  console.log('[camera-state-monitor] registered every 1 min');
}

interface MonitorStats { classes: number; alerts: number; errors: number; }

// 재진입 가드 — 폴링 1회가 60s를 넘으면 다음 tick과 겹쳐 state read-modify-write가 race날 수 있음.
// 단일 인스턴스 가정이라 module-scope flag로 충분.
let running = false;

export async function runCameraMonitor(io: Server): Promise<MonitorStats> {
  const stats: MonitorStats = { classes: 0, alerts: 0, errors: 0 };
  if (running) {
    console.warn('[camera-state-monitor] 이전 실행 진행 중 — 이번 tick skip');
    return stats;
  }
  running = true;
  try {
    return await doRun(io, stats);
  } finally {
    running = false;
  }
}

async function doRun(io: Server, stats: MonitorStats): Promise<MonitorStats> {
  const apiKey = process.env['LIVEKIT_API_KEY'];
  const apiSecret = process.env['LIVEKIT_API_SECRET'];
  const url = process.env['LIVEKIT_URL'] || process.env['LIVEKIT_HOST'];
  if (!apiKey || !apiSecret || !url) {
    console.warn('[camera-state-monitor] LIVEKIT env missing — skip');
    return stats;
  }
  const svc = new RoomServiceClient(url.replace(/^ws/, 'http'), apiKey, apiSecret);

  const configs = await prisma.cameraAlertConfig.findMany({
    where: { enabled: true },
    include: { class: { select: { name: true } } },
  });
  const now = new Date();

  for (const config of configs) {
    stats.classes++;
    const { classId, thresholdSec, recipientUserIds } = config;
    const roomName = `class-${classId}`;

    // 1) 카메라 상태 수집
    let cameras: ParticipantCamera[] = [];
    try {
      const participants = await svc.listParticipants(roomName);
      cameras = participants.map((p) => ({
        identity: p.identity,
        cameraOn: (p.tracks ?? []).some((t) => t.source === TrackSource.CAMERA && !t.muted),
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // "not found" = 빈 룸(정상). 그 외는 연결/인증 오류 → 이 클래스 skip(상태 보존).
      if (!msg.includes('not found')) {
        stats.errors++;
        console.error(`[camera-state-monitor] listParticipants(${roomName}) failed:`, msg);
        continue;
      }
    }

    const byUserAll = aggregateCameraByUser(cameras);
    const allPresentIds = [...byUserAll.keys()];

    // 교육생(STUDENT/MENTOR)만 모니터링 대상 — 강사/매니저/조교는 발표·진행 중 카메라 OFF가
    // 정상이라 알림·넛지 제외. 미등록자/ADMIN도 제외.
    const studentEnrollments = allPresentIds.length > 0
      ? await prisma.enrollment.findMany({
          where: { classId, userId: { in: allPresentIds }, role: { in: ['STUDENT', 'MENTOR'] } },
          select: { userId: true },
        })
      : [];
    const studentIds = new Set(studentEnrollments.map((e) => e.userId));
    const byUser = new Map([...byUserAll].filter(([uid]) => studentIds.has(uid)));
    const presentUserIds = [...byUser.keys()];

    // 대상(교육생) 외 모든 CameraState 정리 (룸 이탈자 + 비-교육생 row 제거)
    if (presentUserIds.length > 0) {
      await prisma.cameraState.deleteMany({ where: { classId, userId: { notIn: presentUserIds } } });
    } else {
      await prisma.cameraState.deleteMany({ where: { classId } });
      continue;
    }

    const existing = await prisma.cameraState.findMany({ where: { classId, userId: { in: presentUserIds } } });
    const existingMap = new Map(existing.map((s) => [s.userId, s]));

    for (const [userId, isOn] of byUser) {
      const prev = existingMap.get(userId);
      const wasOn = prev?.isOn ?? true; // 신규(방금 입장)는 ON 가정
      let lastOffAt = prev?.lastOffAt ?? null;
      let lastOnAt = prev?.lastOnAt ?? null;
      let alertedAt = prev?.alertedAt ?? null;

      if (isOn && !wasOn) { lastOnAt = now; lastOffAt = null; alertedAt = null; }
      else if (!isOn && wasOn) { lastOffAt = now; alertedAt = null; }

      await prisma.cameraState.upsert({
        where: { classId_userId: { classId, userId } },
        create: { classId, userId, isOn, lastOffAt, lastOnAt, alertedAt },
        update: { isOn, lastOffAt, lastOnAt, alertedAt },
      });

      // 2) 임계 초과 → 매니저 알림 + 당사자 넛지 (1회)
      if (shouldAlert({ isOn, lastOffAt, alertedAt }, thresholdSec, now)) {
        const mins = offMinutes(lastOffAt, now);
        const target = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
        try {
          await notifyCameraOff({
            classId,
            className: config.class.name,
            targetUserId: userId,
            targetUserName: target?.name ?? '사용자',
            offMinutes: mins,
            recipientUserIds,
          });
          io.to(`user:${userId}`).emit('video:camera-nudge', { classId, offMinutes: mins });
          await prisma.cameraState.update({ where: { classId_userId: { classId, userId } }, data: { alertedAt: now } });
          stats.alerts++;
        } catch (err) {
          stats.errors++;
          console.error(`[camera-state-monitor] alert failed user=${userId}:`, err);
        }
      }
    }
  }

  if (stats.alerts > 0 || stats.errors > 0) {
    // eslint-disable-next-line no-console
    console.log(`[camera-state-monitor] classes=${stats.classes} alerts=${stats.alerts} errors=${stats.errors}`);
  }
  return stats;
}
