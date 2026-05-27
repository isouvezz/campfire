import type { Server } from 'socket.io';
import type { AuthenticatedSocket } from './auth.js';
import { prisma } from '../lib/prisma.js';
import { isLectureModerator } from '@campfire/shared';

/**
 * roomName 형식: `class:{classId}` — enrollment 검증을 위한 구조적 파싱.
 * Phase 2 UI 활성화 시 클라이언트는 이 포맷으로 emit.
 */
function parseClassRoom(roomName: string): string | null {
  if (typeof roomName !== 'string' || !roomName.startsWith('class:')) return null;
  const classId = roomName.slice('class:'.length);
  return classId.length > 0 ? classId : null;
}

async function isEnrolled(userId: string, classId: string, requireManagement = false): Promise<boolean> {
  const e = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId, classId } },
    select: { role: true },
  });
  if (!e) return false;
  return requireManagement ? isLectureModerator(e.role) : true;
}

export function registerVideoHandlers(io: Server, socket: AuthenticatedSocket): void {
  // 손들기 (수강생 → 강사에게 표시)
  // NOTE: 프론트엔드 UI 미연결 — Phase 2 교실 관리 기능에서 활성화 예정.
  // 검증: roomName='class:{classId}' 포맷 + enrollment 필요. 미검증 시 임의 룸 fanout 가능.
  socket.on('video:hand:raise', async (roomName: string) => {
    const classId = parseClassRoom(roomName);
    if (!classId) return;
    if (socket.user.role !== 'ADMIN' && !(await isEnrolled(socket.user.id, classId))) return;
    io.to(`video:${roomName}`).emit('video:hand:raised', {
      userId: socket.user.id,
      userName: socket.user.name,
    });
  });

  socket.on('video:hand:lower', async (roomName: string) => {
    const classId = parseClassRoom(roomName);
    if (!classId) return;
    if (socket.user.role !== 'ADMIN' && !(await isEnrolled(socket.user.id, classId))) return;
    io.to(`video:${roomName}`).emit('video:hand:lowered', {
      userId: socket.user.id,
    });
  });

  // 전체 음소거 요청 — management 권한 필요.
  socket.on('video:mute:all', async (roomName: string) => {
    const classId = parseClassRoom(roomName);
    if (!classId) return;
    if (socket.user.role !== 'ADMIN' && !(await isEnrolled(socket.user.id, classId, true))) return;
    socket.to(`video:${roomName}`).emit('video:mute:requested', {
      by: socket.user.name,
    });
  });

  // 비디오 룸 join — 같은 룸의 hand/mute 이벤트를 받는 것이므로 enrollment 필수.
  socket.on('video:room:join', async (roomName: string) => {
    const classId = parseClassRoom(roomName);
    if (!classId) return;
    if (socket.user.role !== 'ADMIN' && !(await isEnrolled(socket.user.id, classId))) return;
    socket.join(`video:${roomName}`);
  });

  socket.on('video:room:leave', (roomName: string) => {
    if (typeof roomName !== 'string' || !roomName.startsWith('class:')) return;
    socket.leave(`video:${roomName}`);
  });
}
