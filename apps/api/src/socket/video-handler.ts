import type { Server } from 'socket.io';
import type { AuthenticatedSocket } from './auth.js';

export function registerVideoHandlers(io: Server, socket: AuthenticatedSocket): void {
  // 손들기 (수강생 → 강사에게 표시)
  socket.on('video:hand:raise', (roomName: string) => {
    io.to(`video:${roomName}`).emit('video:hand:raised', {
      userId: socket.user.id,
      userName: socket.user.name,
    });
  });

  // 손 내리기
  socket.on('video:hand:lower', (roomName: string) => {
    io.to(`video:${roomName}`).emit('video:hand:lowered', {
      userId: socket.user.id,
    });
  });

  // 전체 음소거 요청 (강사만)
  socket.on('video:mute:all', (roomName: string) => {
    // 강사 역할 확인은 클라이언트 레벨 + LiveKit 권한으로 처리
    socket.to(`video:${roomName}`).emit('video:mute:requested', {
      by: socket.user.name,
    });
  });

  // 비디오 룸 참여 (소켓 룸 join)
  socket.on('video:room:join', (roomName: string) => {
    socket.join(`video:${roomName}`);
  });

  socket.on('video:room:leave', (roomName: string) => {
    socket.leave(`video:${roomName}`);
  });
}
