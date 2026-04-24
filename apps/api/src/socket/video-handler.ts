import type { Server } from 'socket.io';
import type { AuthenticatedSocket } from './auth.js';

export function registerVideoHandlers(io: Server, socket: AuthenticatedSocket): void {
  // 손들기 (수강생 → 강사에게 표시)
  // NOTE: 프론트엔드 UI 미연결 — Phase 2 교실 관리 기능에서 활성화 예정
  socket.on('video:hand:raise', (roomName: string) => {
    if (!roomName || typeof roomName !== 'string' || !socket.user?.id) return;
    io.to(`video:${roomName}`).emit('video:hand:raised', {
      userId: socket.user.id,
      userName: socket.user.name,
    });
  });

  socket.on('video:hand:lower', (roomName: string) => {
    if (!roomName || typeof roomName !== 'string' || !socket.user?.id) return;
    io.to(`video:${roomName}`).emit('video:hand:lowered', {
      userId: socket.user.id,
    });
  });

  // 전체 음소거 요청 (강사만)
  socket.on('video:mute:all', (roomName: string) => {
    if (!roomName || typeof roomName !== 'string' || !socket.user?.id) return;
    socket.to(`video:${roomName}`).emit('video:mute:requested', {
      by: socket.user.name,
    });
  });

  // 비디오 룸 참여 (소켓 룸 join)
  socket.on('video:room:join', (roomName: string) => {
    if (!roomName || typeof roomName !== 'string') return;
    socket.join(`video:${roomName}`);
  });

  socket.on('video:room:leave', (roomName: string) => {
    if (!roomName || typeof roomName !== 'string') return;
    socket.leave(`video:${roomName}`);
  });
}
