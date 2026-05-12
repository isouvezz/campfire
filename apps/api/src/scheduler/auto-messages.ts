import cron, { type ScheduledTask } from 'node-cron';
import cronParser from 'cron-parser';
import type { Server } from 'socket.io';
import { prisma } from '../lib/prisma.js';

const jobs = new Map<string, ScheduledTask>();

export async function initAutoMessageScheduler(io: Server): Promise<void> {
  const all = await prisma.autoMessage.findMany({ where: { enabled: true } });
  for (const msg of all) registerJob(msg.id, msg.cron, io);
  // eslint-disable-next-line no-console
  console.log(`[scheduler] registered ${all.length} auto-messages`);
}

export function registerJob(autoMessageId: string, cronExpr: string, io: Server): void {
  unregisterJob(autoMessageId);
  const task = cron.schedule(cronExpr, () => { void execute(autoMessageId, io); }, {
    timezone: 'Asia/Seoul',
  });
  jobs.set(autoMessageId, task);
}

export function unregisterJob(autoMessageId: string): void {
  const task = jobs.get(autoMessageId);
  if (task) {
    task.stop();
    jobs.delete(autoMessageId);
  }
}

export function isRegistered(autoMessageId: string): boolean {
  return jobs.has(autoMessageId);
}

async function execute(autoMessageId: string, io: Server): Promise<void> {
  try {
    const msg = await prisma.autoMessage.findUnique({
      where: { id: autoMessageId },
      include: { class: { include: { bot: { include: { user: true } } } } },
    });
    if (!msg || !msg.enabled || !msg.class.bot) {
      unregisterJob(autoMessageId);
      return;
    }

    const channel = await prisma.channel.findUnique({ where: { id: msg.channelId } });
    if (!channel) {
      unregisterJob(autoMessageId);
      return;
    }

    const bot = msg.class.bot.user;

    const message = await prisma.message.create({
      data: { channelId: msg.channelId, userId: bot.id, content: msg.content },
      include: { user: { select: { id: true, name: true, globalRole: true, avatarUrl: true } } },
    });

    io.to(`channel:${msg.channelId}`).emit('chat:message:received', {
      id: message.id,
      channelId: message.channelId,
      userId: message.user.id,
      userName: message.user.name,
      userAvatarUrl: message.user.avatarUrl,
      userRole: null,
      isBot: true,
      content: message.content,
      attachments: [],
      createdAt: message.createdAt.toISOString(),
    });

    const next = cronParser.parseExpression(msg.cron, { tz: 'Asia/Seoul' }).next().toDate();
    await prisma.autoMessage.update({
      where: { id: autoMessageId },
      data: { lastRunAt: new Date(), nextRunAt: next },
    });
  } catch (err) {
    // 단발 실행 에러는 로그만 — 다음 cron tick에 재시도된다. job은 유지.
    console.error(`[scheduler] execute failed for auto-message ${autoMessageId}:`, err);
  }
}

export function calculateNextRunAt(cronExpr: string): Date {
  return cronParser.parseExpression(cronExpr, { tz: 'Asia/Seoul' }).next().toDate();
}
