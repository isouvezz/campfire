import cron, { type ScheduledTask } from 'node-cron';
import cronParser from 'cron-parser';
import type { Server } from 'socket.io';
import { prisma } from '../lib/prisma.js';
import { parseContentMentions, extractUserMentionIds } from '@campfire/shared';
import { fanoutUserMentionNotifications } from '../socket/fanout-user-mention.js';
import { fanoutGroupMentionNotifications } from '../socket/group-mention-fanout.js';
import { fanoutAllMentionNotifications } from '../socket/fanout-all-mention.js';
import { sendPushToUsers } from '../lib/push/index.js';
import { buildPushPayload } from '../lib/push/payload.js';
import { excludeMutedRecipients } from '../lib/push/mute-filter.js';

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

/**
 * web → api 통지로 호출됨. DB 현재 상태에 맞춰 in-memory 등록/해제.
 * - row 없거나 enabled=false → unregister
 * - row 있고 enabled=true → register (기존 등록 있으면 stop 후 재등록)
 */
export async function syncJob(autoMessageId: string, io: Server): Promise<'registered' | 'unregistered'> {
  const msg = await prisma.autoMessage.findUnique({ where: { id: autoMessageId } });
  if (!msg || !msg.enabled) {
    unregisterJob(autoMessageId);
    return 'unregistered';
  }
  registerJob(msg.id, msg.cron, io);
  return 'registered';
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

    const channel = await prisma.channel.findUnique({
      where: { id: msg.channelId },
      select: { id: true, classId: true, isPrivate: true, type: true },
    });
    if (!channel) {
      unregisterJob(autoMessageId);
      return;
    }

    const bot = msg.class.bot.user;

    const message = await prisma.message.create({
      data: { channelId: msg.channelId, userId: bot.id, content: msg.content },
      include: { user: { select: { id: true, name: true, globalRole: true, avatarUrl: true } } },
    });

    // 멘션 해석 — 저장된 content 임베드가 권위(클라 없음).
    // 그룹은 레거시 @@slug + 신규 id 임베드(`[@@이름](group:id)`) 둘 다 해석 (chat-handler/messages-route 파리티).
    const userMentionIds = extractUserMentionIds(msg.content);
    const { groupSlugs, groupIds: idsFromContent, mentionsEveryone } = parseContentMentions(msg.content);
    const resolvedGroups = (groupSlugs.length || idsFromContent.length)
      ? await prisma.group.findMany({
          where: {
            classId: channel.classId,
            OR: [
              ...(groupSlugs.length ? [{ slug: { in: groupSlugs } }] : []),
              ...(idsFromContent.length ? [{ id: { in: idsFromContent } }] : []),
            ],
          },
          select: { id: true },
        })
      : [];
    const groupIds = [...new Set(resolvedGroups.map((g) => g.id))];

    const fanoutBase = {
      messageId: message.id,
      channelId: channel.id,
      classId: channel.classId,
      isPrivateChannel: channel.isPrivate,
      senderId: bot.id,
    };
    let userMentioned: string[] = [];
    let groupMentioned: string[] = [];
    let allMentioned: string[] = [];
    try {
      if (userMentionIds.length) userMentioned = await fanoutUserMentionNotifications({ ...fanoutBase, userIds: userMentionIds });
    } catch (e) { console.error('[auto-msg] user mention fanout 실패', e); }
    try {
      if (groupIds.length) groupMentioned = await fanoutGroupMentionNotifications({ ...fanoutBase, groupIds });
    } catch (e) { console.error('[auto-msg] group mention fanout 실패', e); }
    try {
      if (mentionsEveryone) allMentioned = await fanoutAllMentionNotifications(fanoutBase);
    } catch (e) { console.error('[auto-msg] @all fanout 실패', e); }

    const broadcastMentionedUserIds = Array.from(new Set([...userMentioned, ...groupMentioned]));

    io.to(`channel:${msg.channelId}`).emit('chat:message:received', {
      id: message.id,
      channelId: message.channelId,
      // 크로스클래스 알림 네비 정확도 — 클라가 채널 미로드 시 활성클래스로 오이동하는 것 방지(chat-handler 파리티).
      classId: channel.classId,
      userId: message.user.id,
      userName: message.user.name,
      userAvatarUrl: message.user.avatarUrl,
      userRole: null,
      isBot: true,
      content: message.content,
      attachments: [],
      createdAt: message.createdAt.toISOString(),
      mentionedUserIds: broadcastMentionedUserIds,
      mentionsEveryone,
    });

    // 멘션 수신자에게 모바일 푸시(차단·음소거 제외; 발신자=봇은 fanout이 이미 제외). v1: ALL-구독자 푸시는 스코프 외.
    const pushIds = Array.from(new Set([...broadcastMentionedUserIds, ...allMentioned]));
    if (pushIds.length > 0) {
      void (async () => {
        const blocked = await prisma.userBlock.findMany({
          where: { blockedId: bot.id, blockerId: { in: pushIds } },
          select: { blockerId: true },
        });
        const blockedSet = new Set(blocked.map((r) => r.blockerId));
        const notBlocked = pushIds.filter((id) => !blockedSet.has(id));
        if (notBlocked.length === 0) return;
        const muted = await prisma.channelNotificationSetting.findMany({
          where: { channelId: channel.id, userId: { in: notBlocked }, level: 'NONE' },
          select: { userId: true },
        });
        const notify = excludeMutedRecipients(notBlocked, new Set(muted.map((r) => r.userId)));
        if (notify.length === 0) return;
        const unread = await prisma.notification.groupBy({
          by: ['userId'], where: { userId: { in: notify }, isRead: false }, _count: { _all: true },
        });
        const badge = new Map(unread.map((u) => [u.userId, u._count._all]));
        await sendPushToUsers(notify, buildPushPayload({
          userName: bot.name, content: message.content,
          channelId: channel.id, classId: channel.classId, isDirectMessage: false, mentioned: true,
        }), badge);
      })().catch((e) => console.error('[auto-msg push] 실패', e));
    }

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
