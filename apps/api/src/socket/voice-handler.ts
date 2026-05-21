import type { Server } from 'socket.io';
import type { AuthenticatedSocket } from './auth.js';
import { prisma } from '../lib/prisma.js';
import { openDwellSession, closeDwellSession } from '../lib/dwell-session.js';
import { emitDwellUpdate } from './dwell-emitter.js';

export function registerVoiceHandlers(io: Server, socket: AuthenticatedSocket): void {
  // 보이스 채널 참여 알림 — 같은 채널 룸의 모든 사용자에게 브로드캐스트.
  // emit 자격 검증: 실제 voiceParticipant row 보유자만 fanout 가능. 미검증 시
  // 봇이 임의 channelId 로 spam → 클라이언트 refetch storm.
  socket.on('voice:participant:joined', async (channelId: string) => {
    if (!channelId || typeof channelId !== 'string') return;
    const member = await prisma.voiceParticipant.findFirst({
      where: { channelId, userId: socket.user.id },
      select: { id: true },
    });
    if (!member) return;
    socket.to(`channel:${channelId}`).emit('voice:participant:changed', { channelId });
  });

  // 보이스 채널 퇴장 알림 — 동일하게 emit 자격 검증.
  socket.on('voice:participant:left', async (channelId: string) => {
    if (!channelId || typeof channelId !== 'string') return;
    // leave 직후엔 voiceParticipant row 가 사라졌을 수 있으니, 채널 enrollment 로 대체 검증.
    const channel = await prisma.channel.findUnique({
      where: { id: channelId },
      select: { classId: true, type: true },
    });
    if (!channel || channel.type !== 'VOICE') return;
    if (socket.user.role !== 'ADMIN') {
      const enrollment = await prisma.enrollment.findUnique({
        where: { userId_classId: { userId: socket.user.id, classId: channel.classId } },
        select: { id: true },
      });
      if (!enrollment) return;
    }
    socket.to(`channel:${channelId}`).emit('voice:participant:changed', { channelId });
  });

  // Phase 4a: VOICE 채널 dwell hook — voiceParticipant DB 변경은
  // 기존 REST(/api/v1/voice/[channelId]/join|leave)가 담당. 여기서는 통합 dwell_sessions만 처리.
  socket.on('voice:join', async (channelId: string) => {
    if (!channelId || typeof channelId !== 'string') return;
    try {
      const channel = await prisma.channel.findUnique({
        where: { id: channelId },
        select: { classId: true, type: true },
      });
      if (!channel || channel.type !== 'VOICE') return;

      await openDwellSession({
        userId: socket.user.id,
        classId: channel.classId,
        type: 'VOICE_CHANNEL',
        targetId: channelId,
        closeOtherTargetsOfSameType: true, // 동시에 하나의 voice 채널만
      });
      emitDwellUpdate(io, {
        userId: socket.user.id,
        classId: channel.classId,
        type: 'VOICE_CHANNEL',
        targetId: channelId,
        action: 'open',
        startedAt: new Date().toISOString(),
        endedAt: null,
      });
    } catch (err) {
      console.error('[dwell-session] VOICE_CHANNEL open failed:', err);
    }
  });

  socket.on('voice:leave', async (channelId: string) => {
    if (!channelId || typeof channelId !== 'string') return;
    try {
      // close 전에 classId 확보 — emit 라우팅용 (close 후엔 row.classId가 정답이지만,
      // closeDwellSession이 null 반환할 수도 있으므로 별도 조회로 안전).
      const channel = await prisma.channel.findUnique({
        where: { id: channelId },
        select: { classId: true },
      });
      const closed = await closeDwellSession({
        userId: socket.user.id,
        type: 'VOICE_CHANNEL',
        targetId: channelId,
      });
      emitDwellUpdate(io, {
        userId: socket.user.id,
        classId: channel?.classId ?? null,
        type: 'VOICE_CHANNEL',
        targetId: channelId,
        action: 'close',
        startedAt: closed?.startedAt.toISOString() ?? new Date().toISOString(),
        endedAt: closed?.endedAt?.toISOString() ?? new Date().toISOString(),
      });
    } catch (err) {
      console.error('[dwell-session] VOICE_CHANNEL close failed:', err);
    }
  });
}
