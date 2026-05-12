import type { Server } from 'socket.io';
import type { AuthenticatedSocket } from './auth.js';
import { prisma } from '../lib/prisma.js';
import { closeAllForUser as closeAllActivitySessions } from '../lib/activity-session.js';
import { closeAllForUser as closeAllChannelDwellSessions } from '../lib/channel-dwell-session.js';

// In-memory presence (userId → status info)
interface UserPresence {
  status: string;
  statusMessage: string | null;
  statusEmoji: string | null;
}

const onlineUsers = new Map<string, UserPresence>();

export function registerPresenceHandlers(io: Server, socket: AuthenticatedSocket): void {
  // 현재 온라인 사용자 목록을 신규 연결자에게 전송
  const currentPresence: { userId: string; status: string; statusMessage: string | null; statusEmoji: string | null }[] = [];
  for (const [uid, p] of onlineUsers) {
    if (p.status === 'INVISIBLE') continue;
    currentPresence.push({ userId: uid, status: p.status.toLowerCase(), statusMessage: p.statusMessage, statusEmoji: p.statusEmoji });
  }
  if (currentPresence.length > 0) {
    socket.emit('presence:initial', currentPresence);
  }

  // 연결 시 DB에서 상태 로드 + 온라인 마킹
  prisma.user.findUnique({
    where: { id: socket.user.id },
    select: { status: true, statusMessage: true, statusEmoji: true },
  }).then((user) => {
    const presence: UserPresence = {
      status: user?.status === 'INVISIBLE' ? 'INVISIBLE' : (user?.status ?? 'ONLINE'),
      statusMessage: user?.statusMessage ?? null,
      statusEmoji: user?.statusEmoji ?? null,
    };
    onlineUsers.set(socket.user.id, presence);

    // INVISIBLE이면 오프라인으로 표시
    const broadcastStatus = presence.status === 'INVISIBLE' ? 'offline' : presence.status.toLowerCase();
    io.emit('presence:update', {
      userId: socket.user.id,
      status: broadcastStatus,
      statusMessage: presence.status === 'INVISIBLE' ? null : presence.statusMessage,
      statusEmoji: presence.status === 'INVISIBLE' ? null : presence.statusEmoji,
    });
  }).catch(() => {
    onlineUsers.set(socket.user.id, { status: 'ONLINE', statusMessage: null, statusEmoji: null });
    io.emit('presence:update', { userId: socket.user.id, status: 'online' });
  });

  // 상태 변경
  socket.on('user:status:update', async (data: { status?: string; statusMessage?: string | null; statusEmoji?: string | null }) => {
    if (!data) return;

    const presence = onlineUsers.get(socket.user.id) ?? { status: 'ONLINE', statusMessage: null, statusEmoji: null };

    if (data.status) {
      const upper = data.status.toUpperCase();
      if (['ONLINE', 'IDLE', 'DND', 'INVISIBLE'].includes(upper)) {
        presence.status = upper;
      }
    }
    if (data.statusMessage !== undefined) presence.statusMessage = data.statusMessage;
    if (data.statusEmoji !== undefined) presence.statusEmoji = data.statusEmoji;

    onlineUsers.set(socket.user.id, presence);

    // IDLE/DND/INVISIBLE로 전환되면 모든 열린 활동/채널 세션 종료
    try {
      if (presence.status === 'IDLE' || presence.status === 'DND' || presence.status === 'INVISIBLE') {
        await closeAllActivitySessions(socket.user.id);
        await closeAllChannelDwellSessions(socket.user.id);
      }
    } catch (err) {
      console.error('[activity-session/channel-dwell] status transition close failed:', err);
    }

    // INVISIBLE이면 오프라인으로 브로드캐스트
    const broadcastStatus = presence.status === 'INVISIBLE' ? 'offline' : presence.status.toLowerCase();
    io.emit('presence:update', {
      userId: socket.user.id,
      status: broadcastStatus,
      statusMessage: presence.status === 'INVISIBLE' ? null : presence.statusMessage,
      statusEmoji: presence.status === 'INVISIBLE' ? null : presence.statusEmoji,
    });
  });

  // 연결 해제 시
  socket.on('disconnect', () => {
    const userId = socket.user?.id;
    if (!userId) return; // socket.user가 없으면 무시
    const userSockets = [...io.sockets.sockets.values()].filter(
      (s) => (s as AuthenticatedSocket).user?.id === userId,
    );

    if (userSockets.length === 0) {
      onlineUsers.delete(userId);
      io.emit('presence:update', { userId, status: 'offline', statusMessage: null, statusEmoji: null });
      // 마지막 소켓 disconnect — 모든 활동/채널 dwell 세션 close
      void closeAllActivitySessions(userId).catch((err) => {
        console.error('[activity-session] disconnect close failed:', err);
      });
      void closeAllChannelDwellSessions(userId).catch((err) => {
        console.error('[channel-dwell-session] disconnect close failed:', err);
      });
    }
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
