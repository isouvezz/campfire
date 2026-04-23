import type { Server } from 'socket.io';
import type { AuthenticatedSocket } from './auth.js';

export function registerVoiceHandlers(io: Server, socket: AuthenticatedSocket): void {
  // 보이스 채널 참여 알림 — 같은 채널 룸의 모든 사용자에게 브로드캐스트
  socket.on('voice:participant:joined', (channelId: string) => {
    if (!channelId || typeof channelId !== 'string') return;
    socket.to(`channel:${channelId}`).emit('voice:participant:changed', { channelId });
  });

  // 보이스 채널 퇴장 알림
  socket.on('voice:participant:left', (channelId: string) => {
    if (!channelId || typeof channelId !== 'string') return;
    socket.to(`channel:${channelId}`).emit('voice:participant:changed', { channelId });
  });
}
