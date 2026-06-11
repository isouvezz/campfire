import type { Server } from 'socket.io';
import type { AuthenticatedSocket } from './auth.js';
import { prisma } from '../lib/prisma.js';
import { closeAllForUser as closeAllActivitySessions } from '../lib/activity-session.js';
import { closeAllForUser as closeAllDwellSessions } from '../lib/dwell-session.js';
import { recordHeartbeat } from '../lib/presence-heartbeat.js';
import {
  computeEffectiveStatus,
  toBroadcastStatus,
  isAutoStatus,
  type AutoStatus,
  type ManualOverride,
  type EffectiveStatus,
} from '../lib/presence-aggregate.js';

// ── 멀티 디바이스 presence 상태 (userId 단위) ────────────────────────────────
// 정책(오너 승인 2026-06-04): ONLINE/IDLE은 자동(기기별, online wins),
// DND/INVISIBLE은 수동 override(유저 단위, 자동 집계보다 우선). presence-aggregate.ts 참조.
// 단일 api 인스턴스 가정(메모상 api ×1). 다중 인스턴스는 Phase 5 Redis share.
interface UserState {
  devices: Map<string, AutoStatus>; // socketId → 자동 상태(이 기기가 보고한 ONLINE/IDLE)
  manualOverride: ManualOverride; // 유저 단위 수동 상태(없으면 자동 집계)
  statusMessage: string | null;
  statusEmoji: string | null;
  lastEffective: EffectiveStatus | null; // 마지막으로 broadcast/persist한 유효상태(변화 감지)
}

const users = new Map<string, UserState>();

/** 테스트용 — 모듈 state 초기화. */
export function _resetPresenceForTests(): void {
  users.clear();
}

function effectiveOf(st: UserState): EffectiveStatus {
  return computeEffectiveStatus(st.manualOverride, [...st.devices.values()]);
}

/**
 * 유효상태를 재계산해 "바뀐 경우에만" broadcast + DB 영속 + (ONLINE 이탈 시) 세션 close.
 * 멀티 디바이스 핑퐁 차단의 핵심: 집계값이 안 바뀌면 아무것도 안 한다.
 */
async function applyChange(io: Server, userId: string, st: UserState): Promise<void> {
  // 연결된 기기 없음 + 수동 override 없음 → ONLINE 폴백(computeEffectiveStatus)을 broadcast/persist하지
  // 않는다. 이 상태의 OFFLINE 전이는 disconnect/prune의 last-device 경로가 담당한다. (race로 호출 중
  // 마지막 소켓이 끊겨 devices가 비어도, 끊긴 user를 다시 ONLINE으로 고착시키지 않도록 방어.)
  if (st.devices.size === 0 && st.manualOverride === null) return;
  const effective = effectiveOf(st);
  if (effective === st.lastEffective) return; // 변화 없음 → broadcast/persist/loop 없음

  const prev = st.lastEffective;
  st.lastEffective = effective;

  // ONLINE에서 이탈(IDLE/DND/INVISIBLE)하면 활동/dwell 세션 종료 — 유효상태 기준(다른 기기가
  // 아직 ONLINE이면 effective는 ONLINE 유지되어 닫히지 않는다).
  if (prev === 'ONLINE' && effective !== 'ONLINE') {
    try {
      await closeAllActivitySessions(userId);
      await closeAllDwellSessions(userId, `status_transition_${effective.toLowerCase()}`);
    } catch (err) {
      console.error('[presence] status transition session close failed:', err);
    }
  }

  // DB 영속 — 서버가 User.status의 단일 소유자(클라 PATCH 제거). statusUpdatedAt도 갱신.
  prisma.user
    .update({ where: { id: userId }, data: { status: effective, statusUpdatedAt: new Date() } })
    .catch((e) => { console.error('[presence] persist effective failed', { userId, effective, e }); });

  // broadcast — INVISIBLE은 offline으로 가린다.
  const broadcastStatus = toBroadcastStatus(effective);
  const hidden = effective === 'INVISIBLE';
  io.emit('presence:update', {
    userId,
    status: broadcastStatus,
    statusMessage: hidden ? null : st.statusMessage,
    statusEmoji: hidden ? null : st.statusEmoji,
  });
}

/**
 * 죽은 소켓 슬롯 프루닝 — devices 맵에서 더 이상 연결돼 있지 않은 socketId를 제거하고 재집계.
 *
 * 비정상 종료 등으로 socket의 'disconnect'가 누락되면 그 슬롯이 ONLINE으로 남아, online-wins
 * 집계가 effective를 ONLINE으로 고착시킨다(예: 카메라 자리비움인데 남들에겐 계속 온라인). 라이브
 * 소켓이 user heartbeat를 계속 갱신하므로 per-user heartbeat sweep으로는 안 잡힌다 → 별도 주기 프루닝.
 * 단일 api 인스턴스 가정이므로 io.sockets.sockets(이 노드의 연결 소켓)로 생사 판정.
 */
export async function prunePresenceSockets(io: Server): Promise<void> {
  const connected = io.sockets.sockets; // Map<socketId, Socket> — 현재 연결된 소켓
  for (const [userId, st] of users) {
    let removed = false;
    for (const socketId of [...st.devices.keys()]) {
      if (!connected.has(socketId)) {
        st.devices.delete(socketId);
        removed = true;
      }
    }
    if (!removed) continue;
    if (st.devices.size === 0) {
      // 마지막 슬롯까지 죽음(disconnect 누락 좀비) → last-device disconnect와 동일 처리:
      // 엔트리 제거 + 세션 close + DB OFFLINE(수동 DND/INVISIBLE은 DB 보존) + offline broadcast.
      // husk 누수·stale presence:initial 방지.
      users.delete(userId);
      try {
        await closeAllActivitySessions(userId);
        await closeAllDwellSessions(userId, 'stale_socket_prune');
      } catch (err) {
        console.error('[presence] prune session close failed:', err);
      }
      prisma.user
        .updateMany({ where: { id: userId, status: { in: ['ONLINE', 'IDLE'] } }, data: { status: 'OFFLINE', statusUpdatedAt: new Date() } })
        .catch((e) => { console.warn('[presence] prune OFFLINE update failed', { userId, e }); });
      io.emit('presence:update', { userId, status: 'offline', statusMessage: null, statusEmoji: null });
    } else {
      await applyChange(io, userId, st);
    }
  }
}

export function registerPresenceHandlers(io: Server, socket: AuthenticatedSocket): void {
  const userId = socket.user.id;
  const socketId = socket.id;

  // 기존 state 조회 or 생성.
  let st = users.get(userId);
  if (!st) {
    st = { devices: new Map(), manualOverride: null, statusMessage: null, statusEmoji: null, lastEffective: null };
    users.set(userId, st);
  }
  // 이 기기를 자동 ONLINE으로 등록(연결=활동 가정). DB 로드 후 override가 덮을 수 있음.
  st.devices.set(socketId, 'ONLINE');
  // 모든 소켓(기기)이 user 룸에 조인 — user-타깃 이벤트(lecture:status·settings·dm·breakout·dwell 등)가
  // 전 기기에 전달되도록. (첫 기기만 조인하면, 첫 기기가 끊긴 뒤 남은 기기가 user 이벤트를 못 받는
  // 잠재 버그가 있었다. socket.io는 disconnect 시 해당 소켓만 룸에서 제거하므로 중복/누수 없음.)
  socket.join(`user:${userId}`);

  // 신규 연결자에게 현재 온라인 사용자 스냅샷 전송(INVISIBLE 제외).
  const currentPresence: { userId: string; status: string; statusMessage: string | null; statusEmoji: string | null }[] = [];
  for (const [uid, s] of users) {
    const eff = effectiveOf(s);
    if (eff === 'INVISIBLE') continue;
    if (s.devices.size === 0 && s.manualOverride === null) continue; // 연결 없는 잔여 없음
    currentPresence.push({ userId: uid, status: toBroadcastStatus(eff), statusMessage: s.statusMessage, statusEmoji: s.statusEmoji });
  }
  if (currentPresence.length > 0) {
    socket.emit('presence:initial', currentPresence);
  }

  // 연결 시 DB에서 수동 상태/메시지 로드. DND/INVISIBLE이면 override로 복원(재접속해도 유지).
  // ONLINE/IDLE/OFFLINE은 자동 영역이라 override 없음(이 기기 ONLINE 등록으로 자동 ONLINE 복귀).
  prisma.user
    .findUnique({ where: { id: userId }, select: { status: true, statusMessage: true, statusEmoji: true } })
    .then(async (user) => {
      const cur = users.get(userId);
      if (!cur) return; // 그 사이 전부 disconnect
      const dbStatus = user?.status;
      if (dbStatus === 'DND' || dbStatus === 'INVISIBLE') {
        cur.manualOverride = dbStatus;
      }
      cur.statusMessage = user?.statusMessage ?? null;
      cur.statusEmoji = user?.statusEmoji ?? null;
      await applyChange(io, userId, cur);
    })
    .catch(async () => {
      const cur = users.get(userId);
      if (cur) await applyChange(io, userId, cur);
    });

  // heartbeat — 클라가 60s 주기 ping. sweep이 stale 판정에 사용.
  socket.on('presence:heartbeat', () => {
    void recordHeartbeat(userId).catch(() => {});
  });

  // monitoring summary broadcast용 class room join/leave.
  socket.on('class:room:join', async (data: { classId?: string }) => {
    try {
      if (typeof data?.classId !== 'string' || data.classId.length === 0) return;
      if (socket.user.role !== 'ADMIN') {
        const enrollment = await prisma.enrollment.findUnique({
          where: { userId_classId: { userId: socket.user.id, classId: data.classId } },
          select: { id: true },
        });
        if (!enrollment) return;
      }
      socket.join(`class:${data.classId}`);
    } catch (err) {
      console.error('[presence-handler] class:room:join failed', err);
    }
  });
  socket.on('class:room:leave', (data: { classId?: string }) => {
    if (typeof data?.classId === 'string' && data.classId.length > 0) {
      socket.leave(`class:${data.classId}`);
    }
  });

  // 상태 변경 — 자동(auto:true)은 이 기기 슬롯만, 수동은 유저 단위 override.
  socket.on('user:status:update', async (data: { status?: string; statusMessage?: string | null; statusEmoji?: string | null; auto?: boolean }) => {
    if (!data) return;
    const cur = users.get(userId);
    if (!cur) return;

    if (data.statusMessage !== undefined) cur.statusMessage = data.statusMessage;
    if (data.statusEmoji !== undefined) cur.statusEmoji = data.statusEmoji;

    if (data.status) {
      const upper = data.status.toUpperCase();
      if (data.auto === true) {
        // 자동: 이 기기의 자동 상태만 갱신(ONLINE/IDLE). override는 절대 안 건드림.
        if (isAutoStatus(upper)) cur.devices.set(socketId, upper);
      } else {
        // 수동: 유저 단위 의도.
        if (upper === 'ONLINE') {
          cur.manualOverride = null; // 자동으로 복귀
          cur.devices.set(socketId, 'ONLINE'); // 명시적 활성
        } else if (upper === 'IDLE' || upper === 'DND' || upper === 'INVISIBLE') {
          cur.manualOverride = upper;
        }
      }
    }

    await applyChange(io, userId, cur);
    // 메시지/이모지만 바뀐 경우(status 없음)에도 변경 반영이 필요하면 broadcast.
    if (!data.status && (data.statusMessage !== undefined || data.statusEmoji !== undefined)) {
      const eff = effectiveOf(cur);
      const hidden = eff === 'INVISIBLE';
      io.emit('presence:update', {
        userId,
        status: toBroadcastStatus(eff),
        statusMessage: hidden ? null : cur.statusMessage,
        statusEmoji: hidden ? null : cur.statusEmoji,
      });
    }
  });

  // 연결 해제 — 이 기기 슬롯 제거 후 재집계.
  socket.on('disconnect', async () => {
    const disconnectingUserId = socket.user?.id;
    if (!disconnectingUserId) return;
    const cur = users.get(disconnectingUserId);
    if (!cur) return;

    cur.devices.delete(socketId);

    if (cur.devices.size > 0) {
      // 다른 기기 활성 — 재집계해서 바뀌면 broadcast(예: ONLINE 기기 하나 빠져 IDLE만 남음).
      await applyChange(io, disconnectingUserId, cur);
      return;
    }

    // 마지막 기기 → 세션 close + DB OFFLINE(수동 DND/INVISIBLE은 보존) + offline broadcast.
    users.delete(disconnectingUserId);
    try {
      await closeAllActivitySessions(disconnectingUserId);
    } catch (err) {
      console.error('[activity-session] disconnect close failed:', err);
    }
    try {
      await closeAllDwellSessions(disconnectingUserId, 'last_socket_disconnect');
    } catch (err) {
      console.error('[dwell-session] disconnect close failed:', err);
    }
    // ONLINE/IDLE일 때만 OFFLINE 전환 — 수동 DND/INVISIBLE은 보존(앱 종료 상태에서도 푸시 억제 판정 등).
    try {
      await prisma.user.updateMany({
        where: { id: disconnectingUserId, status: { in: ['ONLINE', 'IDLE'] } },
        data: { status: 'OFFLINE', statusUpdatedAt: new Date() },
      });
    } catch (err) {
      console.warn('[presence-handler] DB OFFLINE update failed', { userId: disconnectingUserId, err });
    }
    io.emit('presence:update', {
      userId: disconnectingUserId,
      status: 'offline',
      statusMessage: null,
      statusEmoji: null,
    });
  });
}

export function getOnlineUsers(): string[] {
  return [...users.entries()]
    .filter(([, s]) => effectiveOf(s) !== 'INVISIBLE')
    .map(([id]) => id);
}

export function getUserPresence(userId: string): { status: string; statusMessage: string | null; statusEmoji: string | null } | null {
  const st = users.get(userId);
  if (!st) return null;
  return { status: effectiveOf(st), statusMessage: st.statusMessage, statusEmoji: st.statusEmoji };
}
