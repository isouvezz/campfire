import type { Server } from 'socket.io';
import type { AuthenticatedSocket } from './auth.js';
import { prisma } from '../lib/prisma.js';
import { isLectureModerator } from '@campfire/shared';
import { randomUUID } from 'crypto';

interface BreakoutRoom {
  id: string;
  name: string;
  participants: string[];
}

interface BreakoutSession {
  classId: string;
  instructorId: string;
  rooms: BreakoutRoom[];
  mode: 'assigned' | 'self-select';
  timerEndsAt: number | null;
  timerHandle: ReturnType<typeof setTimeout> | null;
  helpRequests: Set<string>;
}

// 인메모리 상태 — 클래스당 하나의 브레이크아웃 세션
const sessions = new Map<string, BreakoutSession>();

function getState(session: BreakoutSession) {
  return {
    classId: session.classId,
    rooms: session.rooms,
    mode: session.mode,
    timerEndsAt: session.timerEndsAt,
    instructorId: session.instructorId,
  };
}

function broadcastUpdate(io: Server, session: BreakoutSession) {
  // 모든 참여자 + 강사에게 상태 전파
  const allUserIds = new Set<string>();
  allUserIds.add(session.instructorId);
  for (const room of session.rooms) {
    for (const uid of room.participants) {
      allUserIds.add(uid);
    }
  }
  const state = getState(session);
  for (const uid of allUserIds) {
    io.to(`user:${uid}`).emit('breakout:updated', state);
  }
}

export function registerBreakoutHandlers(io: Server, socket: AuthenticatedSocket): void {
  // 브레이크아웃 룸 생성 (관리역할: 강사·보조강사·매니저 + ADMIN)
  socket.on('breakout:create', async (payload: { classId: string; roomCount: number; mode: 'assigned' | 'self-select'; durationMinutes?: number }) => {
    try {
      if (!payload?.classId || !payload.roomCount) return;

      // 관리역할 확인
      const enrollment = await prisma.enrollment.findUnique({
        where: { userId_classId: { userId: socket.user?.id, classId: payload.classId } },
      });
      if (!enrollment || (!isLectureModerator(enrollment.role) && socket.user.role !== 'ADMIN')) return;

      // 이미 세션이 있으면 무시
      if (sessions.has(payload.classId)) return;

      const roomCount = Math.min(Math.max(payload.roomCount, 2), 20);
      const rooms: BreakoutRoom[] = [];
      for (let i = 0; i < roomCount; i++) {
        rooms.push({ id: randomUUID(), name: `Room ${i + 1}`, participants: [] });
      }

      const session: BreakoutSession = {
        classId: payload.classId,
        instructorId: socket.user?.id,
        rooms,
        mode: payload.mode ?? 'self-select',
        timerEndsAt: payload.durationMinutes ? Date.now() + payload.durationMinutes * 60 * 1000 : null,
        timerHandle: null,
        helpRequests: new Set(),
      };

      // 타이머 설정
      if (session.timerEndsAt) {
        session.timerHandle = setTimeout(() => {
          closeSession(io, payload.classId);
        }, payload.durationMinutes! * 60 * 1000);
      }

      sessions.set(payload.classId, session);

      // 클래스 전체에 알림 (등록된 모든 사용자)
      const enrollments = await prisma.enrollment.findMany({
        where: { classId: payload.classId },
        select: { userId: true },
      });
      const state = getState(session);
      for (const e of enrollments) {
        io.to(`user:${e.userId}`).emit('breakout:created', state);
      }
    } catch (err) {
      console.error('[breakout-handler] breakout:create failed', err);
    }
  });

  // 학생 배정 (강사)
  socket.on('breakout:assign', (payload: { classId: string; assignments: { roomId: string; userId: string }[] }) => {
    const session = sessions.get(payload?.classId);
    if (!session || session.instructorId !== socket.user?.id) return;
    if (!Array.isArray(payload?.assignments)) return;

    for (const { roomId, userId } of payload.assignments) {
      // 기존 룸에서 제거
      for (const room of session.rooms) {
        room.participants = room.participants.filter((id) => id !== userId);
      }
      // 새 룸에 추가
      const target = session.rooms.find((r) => r.id === roomId);
      if (target) target.participants.push(userId);
    }

    broadcastUpdate(io, session);
  });

  // 학생 자발적 참여 (self-select 모드) — enrollment 검증 필수.
  // 미검증 시 외부 인증 사용자가 임의 classId 로 breakout 침투 + 다른 참가자 목록 broadcast 수신.
  socket.on('breakout:join', async (payload: { classId: string; roomId: string }) => {
    const session = sessions.get(payload?.classId);
    if (!session || session.mode !== 'self-select') return;
    if (socket.user.role !== 'ADMIN') {
      const enrollment = await prisma.enrollment.findUnique({
        where: { userId_classId: { userId: socket.user.id, classId: payload.classId } },
        select: { id: true },
      });
      if (!enrollment) return;
    }

    // 기존 룸에서 제거
    for (const room of session.rooms) {
      room.participants = room.participants.filter((id) => id !== socket.user?.id);
    }
    // 새 룸에 추가
    const target = session.rooms.find((r) => r.id === payload.roomId);
    if (target) target.participants.push(socket.user?.id);

    broadcastUpdate(io, session);
  });

  // 학생 퇴장
  socket.on('breakout:leave', (payload: { classId: string }) => {
    const session = sessions.get(payload?.classId);
    if (!session) return;

    for (const room of session.rooms) {
      room.participants = room.participants.filter((id) => id !== socket.user?.id);
    }

    broadcastUpdate(io, session);
  });

  // 도움 요청 — enrollment 검증 필수. 미검증 시 외부 사용자가 임의 classId 의
  // 강사에게 자기 이름으로 spam 가능.
  socket.on('breakout:help:request', async (payload: { classId: string }) => {
    const session = sessions.get(payload?.classId);
    if (!session) return;
    if (socket.user.role !== 'ADMIN') {
      const enrollment = await prisma.enrollment.findUnique({
        where: { userId_classId: { userId: socket.user.id, classId: payload.classId } },
        select: { id: true },
      });
      if (!enrollment) return;
    }

    session.helpRequests.add(socket.user?.id);
    io.to(`user:${session.instructorId}`).emit('breakout:help:requested', {
      classId: payload.classId,
      userId: socket.user?.id,
      userName: socket.user.name,
    });
  });

  // 도움 요청 해제 (강사)
  socket.on('breakout:help:clear', (payload: { classId: string; userId: string }) => {
    const session = sessions.get(payload?.classId);
    if (!session || session.instructorId !== socket.user?.id) return;
    if (!payload?.userId) return;
    session.helpRequests.delete(payload.userId);
  });

  // 전체 공지
  socket.on('breakout:broadcast', (payload: { classId: string; message: string }) => {
    const session = sessions.get(payload?.classId);
    if (!session || session.instructorId !== socket.user?.id) return;
    if (!payload.message?.trim()) return;

    for (const room of session.rooms) {
      for (const uid of room.participants) {
        io.to(`user:${uid}`).emit('breakout:broadcast:received', {
          classId: payload.classId,
          message: payload.message.trim(),
          from: socket.user.name,
        });
      }
    }
  });

  // 세션 종료 (강사)
  socket.on('breakout:close', (payload: { classId: string }) => {
    const session = sessions.get(payload?.classId);
    if (!session || session.instructorId !== socket.user?.id) return;
    closeSession(io, payload.classId);
  });
}

function closeSession(io: Server, classId: string) {
  const session = sessions.get(classId);
  if (!session) return;

  if (session.timerHandle) clearTimeout(session.timerHandle);

  // 모든 참여자에게 종료 알림
  const allUserIds = new Set<string>();
  allUserIds.add(session.instructorId);
  for (const room of session.rooms) {
    for (const uid of room.participants) {
      allUserIds.add(uid);
    }
  }
  for (const uid of allUserIds) {
    io.to(`user:${uid}`).emit('breakout:closed', { classId });
  }

  sessions.delete(classId);
}
