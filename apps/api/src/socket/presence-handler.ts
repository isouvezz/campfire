import type { Server } from 'socket.io';
import type { AuthenticatedSocket } from './auth.js';
import { pubClient } from '../lib/redis.js';

const PRESENCE_PREFIX = 'presence:';

export function registerPresenceHandlers(io: Server, socket: AuthenticatedSocket): void {
  // 연결 시 온라인 마킹
  markOnline(socket.user.id).then(() => {
    io.emit('presence:update', { userId: socket.user.id, status: 'online' });
  }).catch(console.error);

  // 연결 해제 시 오프라인
  socket.on('disconnect', () => {
    // 같은 유저의 다른 소켓이 아직 연결 중인지 확인
    const userSockets = [...io.sockets.sockets.values()].filter(
      (s) => (s as AuthenticatedSocket).user?.id === socket.user.id,
    );

    if (userSockets.length === 0) {
      markOffline(socket.user.id).then(() => {
        io.emit('presence:update', { userId: socket.user.id, status: 'offline' });
      }).catch(console.error);
    }
  });
}

async function markOnline(userId: string): Promise<void> {
  await pubClient.set(`${PRESENCE_PREFIX}${userId}`, 'online', { EX: 3600 });
}

async function markOffline(userId: string): Promise<void> {
  await pubClient.del(`${PRESENCE_PREFIX}${userId}`);
}

export async function getOnlineUsers(): Promise<string[]> {
  const keys = await pubClient.keys(`${PRESENCE_PREFIX}*`);
  return keys.map((k) => k.replace(PRESENCE_PREFIX, ''));
}
