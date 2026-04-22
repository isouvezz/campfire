import type { Server } from 'socket.io';
import type { AuthenticatedSocket } from './auth.js';

// In-memory presence (Redis 미연결 시 폴백, 단일 노드에서 동작)
const onlineUsers = new Set<string>();

export function registerPresenceHandlers(io: Server, socket: AuthenticatedSocket): void {
  // 연결 시 온라인 마킹
  onlineUsers.add(socket.user.id);
  io.emit('presence:update', { userId: socket.user.id, status: 'online' });

  // 연결 해제 시 오프라인
  socket.on('disconnect', () => {
    // 같은 유저의 다른 소켓이 아직 연결 중인지 확인
    const userSockets = [...io.sockets.sockets.values()].filter(
      (s) => (s as AuthenticatedSocket).user?.id === socket.user.id,
    );

    if (userSockets.length === 0) {
      onlineUsers.delete(socket.user.id);
      io.emit('presence:update', { userId: socket.user.id, status: 'offline' });
    }
  });
}

export function getOnlineUsers(): string[] {
  return [...onlineUsers];
}
