import type { Server } from 'socket.io';
import { SendMessageSchema } from '@campfire/shared';
import type { AuthenticatedSocket } from './auth.js';
import { prisma } from '../lib/prisma.js';
import { chatMessagesCounter, chatMessageLatency } from '../lib/metrics.js';

export function registerChatHandlers(io: Server, socket: AuthenticatedSocket): void {
  // 채널 입장 (enrollment 검증)
  socket.on('chat:channel:join', async (channelId: string) => {
    const channel = await prisma.channel.findUnique({
      where: { id: channelId },
      select: { classId: true },
    });
    if (!channel) return;

    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: socket.user.id, classId: channel.classId } },
    });
    if (!enrollment) return;

    socket.join(`channel:${channelId}`);
  });

  // 채널 퇴장
  socket.on('chat:channel:leave', (channelId: string) => {
    socket.leave(`channel:${channelId}`);
  });

  // 메시지 전송
  socket.on('chat:message:send', async (payload: unknown, ack?: (result: unknown) => void) => {
    const parsed = SendMessageSchema.safeParse(payload);

    if (!parsed.success) {
      ack?.({ ok: false, error: 'Invalid message format' });
      return;
    }

    const startTime = Date.now();

    try {
      // 채널 존재 + enrollment 확인
      const channel = await prisma.channel.findUnique({
        where: { id: parsed.data.channelId },
        select: { classId: true },
      });

      if (!channel) {
        ack?.({ ok: false, error: 'Channel not found' });
        return;
      }

      const enrollment = await prisma.enrollment.findUnique({
        where: {
          userId_classId: {
            userId: socket.user.id,
            classId: channel.classId,
          },
        },
      });

      if (!enrollment) {
        ack?.({ ok: false, error: 'Not enrolled' });
        return;
      }

      // DB 저장
      const message = await prisma.message.create({
        data: {
          channelId: parsed.data.channelId,
          userId: socket.user.id,
          content: parsed.data.content,
        },
      });

      const broadcastPayload = {
        id: message.id,
        channelId: message.channelId,
        userId: socket.user.id,
        userName: socket.user.name,
        content: message.content,
        createdAt: message.createdAt.toISOString(),
      };

      // 룸 전체에 브로드캐스트 (본인 포함)
      io.to(`channel:${parsed.data.channelId}`).emit('chat:message:received', broadcastPayload);

      chatMessagesCounter.inc({ status: 'success' });
      chatMessageLatency.observe(Date.now() - startTime);
      ack?.({ ok: true, messageId: message.id });
    } catch (err) {
      chatMessagesCounter.inc({ status: 'error' });
      console.error('chat:message:send error:', err);
      ack?.({ ok: false, error: 'Internal error' });
    }
  });
}
