import type { Server } from 'socket.io';
import type { AuthenticatedSocket } from './auth.js';
import { prisma } from '../lib/prisma.js';
import { closeAllForUser as closeAllActivitySessions } from '../lib/activity-session.js';
import { closeAllForUser as closeAllChannelDwellSessions } from '../lib/channel-dwell-session.js';
import { closeAllForUser as closeAllDwellSessions } from '../lib/dwell-session.js';
import { recordHeartbeat } from '../lib/presence-heartbeat.js';

// In-memory presence (userId → status info)
interface UserPresence {
  status: string;
  statusMessage: string | null;
  statusEmoji: string | null;
}

const onlineUsers = new Map<string, UserPresence>();

// 사용자 ID → 활성 socket 개수. presence-handler가 connect/disconnect에서 단독 관리.
// 다중 인스턴스 환경은 Phase 5에서 Redis로 share — 현재는 single instance 가정.
// io.sockets enumeration race를 피하기 위해 ref-count가 "마지막 socket" 판정의 single source of truth.
const userSocketRefCount = new Map<string, number>();

/** 테스트용 — 모듈 state 초기화. */
export function _resetRefCountForTests(): void {
  userSocketRefCount.clear();
}

export function registerPresenceHandlers(io: Server, socket: AuthenticatedSocket): void {
  const userId = socket.user.id;

  // ref-count 증가 + 첫 socket이면 user room join (DM dwell:update broadcast용 — Task 16).
  // io.sockets enumeration 대신 module-scope Map으로 "마지막 socket" 판정.
  const prevRefCount = userSocketRefCount.get(userId) ?? 0;
  userSocketRefCount.set(userId, prevRefCount + 1);
  if (prevRefCount === 0) {
    socket.join(`user:${userId}`);
  }

  // 현재 온라인 사용자 목록을 신규 연결자에게 전송
  const currentPresence: { userId: string; status: string; statusMessage: string | null; statusEmoji: string | null }[] = [];
  for (const [uid, p] of onlineUsers) {
    if (p.status === 'INVISIBLE') continue;
    currentPresence.push({ userId: uid, status: p.status.toLowerCase(), statusMessage: p.statusMessage, statusEmoji: p.statusEmoji });
  }
  if (currentPresence.length > 0) {
    socket.emit('presence:initial', currentPresence);
  }

  // 연결 시 DB에서 상태 로드 + 온라인 마킹.
  // OFFLINE에서 재접속한 경우 ONLINE으로 자동 복귀 (heartbeat sweep / disconnect 이후 reconnect).
  // 사용자가 명시적으로 IDLE/DND/INVISIBLE 설정한 경우는 그 상태 유지.
  prisma.user.findUnique({
    where: { id: userId },
    select: { status: true, statusMessage: true, statusEmoji: true },
  }).then(async (user) => {
    const wasOffline = user?.status === 'OFFLINE';
    const effectiveStatus = wasOffline ? 'ONLINE' : (user?.status ?? 'ONLINE');
    if (wasOffline) {
      await prisma.user.update({
        where: { id: userId },
        data: { status: 'ONLINE', statusUpdatedAt: new Date() },
      }).catch((e) => { console.error('[presence] reconnect ONLINE update failed', e); });
    }
    const presence: UserPresence = {
      status: effectiveStatus === 'INVISIBLE' ? 'INVISIBLE' : effectiveStatus,
      statusMessage: user?.statusMessage ?? null,
      statusEmoji: user?.statusEmoji ?? null,
    };
    onlineUsers.set(userId, presence);

    const broadcastStatus = presence.status === 'INVISIBLE' ? 'offline' : presence.status.toLowerCase();
    io.emit('presence:update', {
      userId,
      status: broadcastStatus,
      statusMessage: presence.status === 'INVISIBLE' ? null : presence.statusMessage,
      statusEmoji: presence.status === 'INVISIBLE' ? null : presence.statusEmoji,
    });
  }).catch(() => {
    onlineUsers.set(userId, { status: 'ONLINE', statusMessage: null, statusEmoji: null });
    io.emit('presence:update', { userId, status: 'online' });
  });

  // heartbeat — 클라이언트가 60s 주기로 ping. presence-heartbeat sweep이 stale 판정에 사용.
  // recordHeartbeat 내부에서 P2025/기타 에러 swallow. 추가 try/catch는 방어적으로 한 겹 더.
  socket.on('presence:heartbeat', () => {
    void recordHeartbeat(userId).catch(() => {
      // best-effort: heartbeat 실패가 socket을 깨뜨리면 안 됨.
    });
  });

  // Phase 4b: monitoring summary broadcast 수신을 위한 class room join/leave.
  // 클라이언트(useClassRoom)가 활성 클래스 진입 시 join, 이탈 시 leave.
  // enrollment 검증 — dwell broadcast 가 class room 에 fan-out 되므로 enrollment
  // 없으면 다른 클래스의 활동 흐름이 leak.
  socket.on('class:room:join', async (data: { classId?: string }) => {
    if (typeof data?.classId !== 'string' || data.classId.length === 0) return;
    if (socket.user.role !== 'ADMIN') {
      const enrollment = await prisma.enrollment.findUnique({
        where: { userId_classId: { userId: socket.user.id, classId: data.classId } },
        select: { id: true },
      });
      if (!enrollment) return;
    }
    socket.join(`class:${data.classId}`);
  });
  socket.on('class:room:leave', (data: { classId?: string }) => {
    if (typeof data?.classId === 'string' && data.classId.length > 0) {
      socket.leave(`class:${data.classId}`);
    }
  });

  // 상태 변경
  socket.on('user:status:update', async (data: { status?: string; statusMessage?: string | null; statusEmoji?: string | null }) => {
    if (!data) return;

    const presence = onlineUsers.get(userId) ?? { status: 'ONLINE', statusMessage: null, statusEmoji: null };

    if (data.status) {
      const upper = data.status.toUpperCase();
      if (['ONLINE', 'IDLE', 'DND', 'INVISIBLE'].includes(upper)) {
        presence.status = upper;
      }
    }
    if (data.statusMessage !== undefined) presence.statusMessage = data.statusMessage;
    if (data.statusEmoji !== undefined) presence.statusEmoji = data.statusEmoji;

    onlineUsers.set(userId, presence);

    // IDLE/DND/INVISIBLE로 전환되면 모든 열린 활동/채널/dwell 세션 종료
    try {
      if (presence.status === 'IDLE' || presence.status === 'DND' || presence.status === 'INVISIBLE') {
        await closeAllActivitySessions(userId);
        await closeAllChannelDwellSessions(userId);
        await closeAllDwellSessions(userId, `status_transition_${presence.status.toLowerCase()}`);
      }
    } catch (err) {
      console.error('[activity-session/channel-dwell/dwell] status transition close failed:', err);
    }

    // INVISIBLE이면 오프라인으로 브로드캐스트
    const broadcastStatus = presence.status === 'INVISIBLE' ? 'offline' : presence.status.toLowerCase();
    io.emit('presence:update', {
      userId,
      status: broadcastStatus,
      statusMessage: presence.status === 'INVISIBLE' ? null : presence.statusMessage,
      statusEmoji: presence.status === 'INVISIBLE' ? null : presence.statusEmoji,
    });
  });

  // 연결 해제 시 — ref-count 기반 "마지막 socket" 판정 (io.sockets enumeration race 제거).
  socket.on('disconnect', async () => {
    const disconnectingUserId = socket.user?.id;
    if (!disconnectingUserId) return;

    // 1) 메모리 ref-count 감소.
    const remaining = (userSocketRefCount.get(disconnectingUserId) ?? 1) - 1;
    if (remaining > 0) {
      userSocketRefCount.set(disconnectingUserId, remaining);
      return; // 다른 탭 활성 — 아무것도 안 함
    }
    userSocketRefCount.delete(disconnectingUserId);

    // 2) 마지막 socket → dwell/activity/channel-dwell 모두 close + DB OFFLINE 즉시.
    try {
      await closeAllActivitySessions(disconnectingUserId);
    } catch (err) {
      console.error('[activity-session] disconnect close failed:', err);
    }
    try {
      await closeAllChannelDwellSessions(disconnectingUserId);
    } catch (err) {
      console.error('[channel-dwell-session] disconnect close failed:', err);
    }
    try {
      await closeAllDwellSessions(disconnectingUserId, 'last_socket_disconnect');
    } catch (err) {
      console.error('[dwell-session] disconnect close failed:', err);
    }

    // 3) DB User.status = OFFLINE 즉시 (heartbeat sweep을 기다리지 않음).
    try {
      await prisma.user.update({
        where: { id: disconnectingUserId },
        data: { status: 'OFFLINE', statusUpdatedAt: new Date() },
      });
    } catch (err) {
      // 사용자가 삭제된 직후 등 P2025는 무시. 기타 에러는 로그.
      console.warn('[presence-handler] DB OFFLINE update failed', { userId: disconnectingUserId, err });
    }

    // 4) in-memory presence 정리 + broadcast (기존 lowercase 형식 유지: 'offline').
    onlineUsers.delete(disconnectingUserId);
    io.emit('presence:update', {
      userId: disconnectingUserId,
      status: 'offline',
      statusMessage: null,
      statusEmoji: null,
    });
  });
}

export function getOnlineUsers(): string[] {
  return [...onlineUsers.entries()]
    .filter(([, p]) => p.status !== 'INVISIBLE')
    .map(([id]) => id);
}

export function getUserPresence(userId: string): UserPresence | null {
  return onlineUsers.get(userId) ?? null;
}
