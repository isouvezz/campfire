import type { Server } from 'socket.io';
import { SendMessageSchema, EditMessageSchema, isManagementRole, canAccessChannelContent, parseContentMentions } from '@campfire/shared';
import type { AuthenticatedSocket } from './auth.js';
import { prisma } from '../lib/prisma.js';
import { chatMessagesCounter, chatMessageLatency } from '../lib/metrics.js';
import { fanoutGroupMentionNotifications } from './group-mention-fanout.js';
import { fanoutAllMentionNotifications } from './fanout-all-mention.js';
import { fanoutUserMentionNotifications } from './fanout-user-mention.js';
import { recordChannelEnter as recordActivityEnter } from '../lib/activity-session.js';
import { openDwellSession } from '../lib/dwell-session.js';
import { emitDwellUpdate } from './dwell-emitter.js';
import { isDmParticipant, getDmParticipants } from '../lib/dm-name.js';
import { rateLimit } from './rate-limit.js';
import { buildPushPayload } from '../lib/push/payload.js';
import { sendPushToUsers } from '../lib/push/index.js';
import { excludeMutedRecipients } from '../lib/push/mute-filter.js';
import { mergeAllSubscribers } from '../lib/push/all-fanout.js';
import { isBlockedBy } from '../lib/blocks.js';

export function registerChatHandlers(io: Server, socket: AuthenticatedSocket): void {
  // 채널 입장 (enrollment 검증, DM은 스킵)
  socket.on('chat:channel:join', async (channelId: string) => {
    const channel = await prisma.channel.findUnique({
      where: { id: channelId },
      select: { classId: true, type: true, name: true, isPrivate: true },
    });
    if (!channel) return;

    // DM 채널 — 구조적 파싱으로 참가자 확인 (substring includes는 false-positive 위험)
    if (channel.type === 'DM') {
      if (!isDmParticipant(channel.name, socket.user.id)) return;
      socket.join(`channel:${channelId}`);

      // DM dwell — classId=null + exclusive (한 번에 하나의 DM만 활성).
      // Phase 4a: 통합 dwell_sessions 테이블로 DM 활동 추적.
      try {
        await openDwellSession({
          userId: socket.user.id,
          classId: null,
          type: 'DM',
          targetId: channelId,
          closeOtherTargetsOfSameType: true,
        });
        emitDwellUpdate(io, {
          userId: socket.user.id,
          classId: null,
          type: 'DM',
          targetId: channelId,
          action: 'open',
          startedAt: new Date().toISOString(),
          endedAt: null,
        });
      } catch (err) {
        console.error('[dwell-session] DM open failed:', err);
      }
      return;
    }

    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: socket.user.id, classId: channel.classId } },
    });
    if (!enrollment) return;

    const allowed = await canAccessChannelContent({
      prisma,
      channelId,
      userId: socket.user.id,
      enrollment,
      userRole: socket.user.role,
    });
    if (!allowed) {
      socket.emit('chat:channel:join:error', { code: 'FORBIDDEN' });
      return;
    }

    socket.join(`channel:${channelId}`);

    // VOICE는 voice-handler가 dwell 담당 — 여기서는 hook 안 함 (중복 방지).
    if (channel.type === 'VOICE') return;

    // 활동 세션 라이프사이클 — 클래스 채널 진입 시 (DM/VOICE 제외).
    // 같은 사용자가 다른 클래스로 이동하면 lib가 이전 세션을 close.
    try {
      await recordActivityEnter(socket.user.id, channel.classId);
    } catch (err) {
      console.error('[activity-session] recordChannelEnter failed:', err);
      // 활동 추적 실패는 채팅 동작에 영향 주지 않음
    }

    // 채널 dwell 세션 — TEXT/ANNOUNCEMENT만 (VOICE/DM 제외).
    // DM은 위 early return으로 처리됨. VOICE는 위 type 체크로 제외.
    if (channel.type === 'TEXT' || channel.type === 'ANNOUNCEMENT') {
      // 통합 dwell_sessions 단일 소스 (channel_dwell_sessions는 폐기됨).
      try {
        await openDwellSession({
          userId: socket.user.id,
          classId: channel.classId,
          type: 'CHAT_CHANNEL',
          targetId: channelId,
          closeOtherTargetsOfSameType: true,
        });
        emitDwellUpdate(io, {
          userId: socket.user.id,
          classId: channel.classId,
          type: 'CHAT_CHANNEL',
          targetId: channelId,
          action: 'open',
          startedAt: new Date().toISOString(),
          endedAt: null,
        });
      } catch (err) {
        console.error('[dwell-session] CHAT_CHANNEL open failed:', err);
      }
    }
  });

  // 배치 채널 입장 — 여러 채널을 한 번에 join (초기 로딩 최적화)
  socket.on('chat:channels:join-batch', async (channelIds: string[]) => {
    if (!Array.isArray(channelIds) || channelIds.length === 0) return;

    // 50개 초과는 잘림 — 운영에서 발견 시 페이지네이션 도입 검토
    if (channelIds.length > 50) {
      console.warn(`[chat:channels:join-batch] user=${socket.user.id} requested ${channelIds.length} channels, capped to 50`);
    }

    // 한 번의 쿼리로 모든 채널 정보 조회
    const channels = await prisma.channel.findMany({
      where: { id: { in: channelIds.slice(0, 50) } },
      select: { id: true, classId: true, type: true, name: true, isPrivate: true },
    });

    // 유저의 전체 enrollment 조회 (1회)
    const enrollments = await prisma.enrollment.findMany({
      where: { userId: socket.user.id },
      select: { classId: true, role: true },
    });
    const enrollmentMap = new Map(enrollments.map((e) => [e.classId, e.role]));

    // 배치 join은 실시간 메시지 수신용 socket.join만 수행한다.
    // 체류(dwell)는 "실제 보고 있는 단일 채널"에서만 생성해야 정확하다(chat:channel:join 경로,
    // closeOtherTargetsOfSameType로 한 번에 하나만 열림). 과거엔 배치가 구독 채널마다 dwell을
    // 병렬로 열어 체류 시간이 채널 수만큼(20~70배) 과집계됐음(2026-05-31 수정).
    let firstClassId: string | null = null;

    for (const ch of channels) {
      if (ch.type === 'DM') {
        if (isDmParticipant(ch.name, socket.user.id)) {
          socket.join(`channel:${ch.id}`);
        }
        continue;
      }

      const role = enrollmentMap.get(ch.classId);
      if (!role) continue;

      // 비공개 채널은 canAccessChannelContent로 통일 — bypass=false + 그룹 멤버 케이스 정확 처리.
      if (ch.isPrivate) {
        const allowed = await canAccessChannelContent({
          prisma,
          channelId: ch.id,
          userId: socket.user.id,
          enrollment: { role },
          userRole: socket.user.role,
        });
        if (!allowed) continue;
      }

      socket.join(`channel:${ch.id}`);
      if (!firstClassId && (ch.type === 'TEXT' || ch.type === 'ANNOUNCEMENT')) {
        firstClassId = ch.classId;
      }
      // VOICE는 voice-handler, 체류 dwell은 단일 join이 담당 — 배치는 socket.join만.
    }

    // 활동 세션(클래스 체류)만 진입 기록 — 체류 dwell은 단일 join에서 생성.
    if (firstClassId) {
      try {
        await recordActivityEnter(socket.user.id, firstClassId);
      } catch (err) {
        console.error('[activity-session] batch recordChannelEnter failed:', err);
      }
    }
  });

  // 채널 퇴장
  socket.on('chat:channel:leave', (channelId: string) => {
    socket.leave(`channel:${channelId}`);
  });

  // 메시지 전송 — rate limit (10초당 30개). DB 쓰기 + fanout 비용이 가장 큰 이벤트.
  socket.on('chat:message:send', async (payload: unknown, ack?: (result: unknown) => void) => {
    if (!rateLimit(`msg:${socket.user.id}`, 30, 10_000)) {
      ack?.({ ok: false, error: 'Rate limit exceeded — slow down' });
      return;
    }
    const parsed = SendMessageSchema.safeParse(payload);

    if (!parsed.success) {
      ack?.({ ok: false, error: 'Invalid message format' });
      return;
    }

    const startTime = Date.now();

    try {
      const channel = await prisma.channel.findUnique({
        where: { id: parsed.data.channelId },
        select: { classId: true, isPrivate: true, type: true, name: true },
      });

      if (!channel) {
        ack?.({ ok: false, error: 'Channel not found' });
        return;
      }

      const enrollment = await prisma.enrollment.findUnique({
        where: {
          userId_classId: { userId: socket.user.id, classId: channel.classId },
        },
      });

      // DM은 enrollment 대신 참가자 검증 — 발신자가 DM 채널 classId 클래스에 미소속이어도(크로스클래스 DM)
      // 답장 가능해야 한다. join 핸들러(chat:channel:join)와 동일 분기. 텍스트 DM은 이 소켓 경로로 전송됨
      // (첨부는 REST). 이 분기 누락으로 다른 클래스 사용자가 보낸 DM에 텍스트 답장이 'Not enrolled'로 실패했었음.
      if (channel.type === 'DM') {
        if (!isDmParticipant(channel.name, socket.user.id)) {
          ack?.({ ok: false, error: 'Not a DM participant' });
          return;
        }
        // 차단 가드: DM 상대 중 누구라도 나(발신자)를 차단했으면 전송 거부
        const dmOthers = getDmParticipants(channel.name).filter((id) => id !== socket.user.id);
        for (const other of dmOthers) {
          if (await isBlockedBy(other, socket.user.id)) {
            ack?.({ ok: false, error: 'BLOCKED' });
            return;
          }
        }
      } else if (!enrollment) {
        ack?.({ ok: false, error: 'Not enrolled' });
        return;
      }

      // 비공개 채널 콘텐츠 권한 — bypass·그룹·멤버 모두 통합 분기. (DM은 비공개 아님 → enrollment 보장)
      if (channel.isPrivate && enrollment) {
        const allowed = await canAccessChannelContent({
          prisma,
          channelId: parsed.data.channelId,
          userId: socket.user.id,
          enrollment: { role: enrollment.role },
          userRole: socket.user.role,
        });
        if (!allowed) {
          ack?.({ ok: false, error: 'Not a member of this private channel' });
          return;
        }
      }

      // 그룹 mention 검증 — content의 @@슬러그 패턴 자동 추출 (소켓/REST 공용 파서).
      // 클라이언트가 명시적 mentionedGroupIds 보내면 합집합. 같은 클래스 그룹만 허용.
      const slugsFromContent = parseContentMentions(parsed.data.content).groupSlugs;
      const explicitGroupIds = parsed.data.mentionedGroupIds ?? [];
      const validGroupIds: string[] = [];
      if (slugsFromContent.length > 0 || explicitGroupIds.length > 0) {
        const groups = await prisma.group.findMany({
          where: {
            classId: channel.classId,
            OR: [
              ...(slugsFromContent.length > 0 ? [{ slug: { in: slugsFromContent } }] : []),
              ...(explicitGroupIds.length > 0 ? [{ id: { in: explicitGroupIds } }] : []),
            ],
          },
          select: { id: true },
        });
        validGroupIds.push(...groups.map((g) => g.id));
      }

      // 사용자(@) mention — 에디터 멘션 노드 id. 본문엔 @이름만 직렬화되므로 id로 별도 전달받음.
      // 본인(보낸이)은 멘션 대상에서 제외. 가시성 검증은 fanout에서.
      const mentionedUserIds = Array.from(new Set(parsed.data.mentionedUserIds ?? [])).filter(
        (id) => id !== socket.user.id,
      );

      const mentionsData = [
        ...validGroupIds.map((groupId) => ({ type: 'group' as const, groupId })),
        ...mentionedUserIds.map((userId) => ({ type: 'user' as const, userId })),
      ];

      const message = await prisma.message.create({
        data: {
          channelId: parsed.data.channelId,
          userId: socket.user.id,
          content: parsed.data.content,
          mentions: mentionsData.length > 0 ? mentionsData : undefined,
        },
        include: { user: { select: { avatarUrl: true } } },
      });

      // 그룹 mention 알림 fanout — 그룹 멤버 ∩ 채널 가시 사용자.
      // private 채널은 ChannelMember 또는 관리역할(INSTRUCTOR/ASSISTANT/MANAGER)/ADMIN만 가시. public 채널은 enrollment.
      // 그룹 멤버 list에서 본인(보낸이) 제외 + 가시 권한 있는 멤버에만 notification 생성.
      // 브로드캐스트 mentionedUserIds용 — fanout이 채널 가시성으로 필터한 수신자 id.
      let groupMentionedIds: string[] = [];
      let userMentionedIds: string[] = [];
      let allMentionedIds: string[] = [];
      if (validGroupIds.length > 0) {
        try {
          groupMentionedIds = await fanoutGroupMentionNotifications({
            messageId: message.id,
            channelId: parsed.data.channelId,
            classId: channel.classId,
            isPrivateChannel: channel.isPrivate,
            senderId: socket.user.id,
            groupIds: validGroupIds,
          });
        } catch (err) {
          console.error('[chat-handler] group mention fanout failed', err);
          // 알림 실패해도 메시지는 성공 — 사용자 영향 0
        }
      }

      // @all mention 감지 — 누구나 사용 가능, public/private 채널 모두에서 채널 가시 사용자에게 fanout.
      // spec: docs/superpowers/specs/2026-05-11-chat-ux-fixes-design.md §3
      const hasAllMention = parseContentMentions(parsed.data.content).mentionsEveryone;
      if (hasAllMention) {
        try {
          allMentionedIds = await fanoutAllMentionNotifications({
            messageId: message.id,
            channelId: parsed.data.channelId,
            classId: channel.classId,
            isPrivateChannel: channel.isPrivate,
            senderId: socket.user.id,
          });
        } catch (err) {
          console.error('[chat-handler] @all fanout failed', err);
          // 알림 실패해도 메시지는 성공
        }
      }

      // 사용자(@) mention 알림 fanout — 멘션 대상 ∩ 채널 가시 사용자. (group/@all과 동일 패턴)
      if (mentionedUserIds.length > 0) {
        try {
          userMentionedIds = await fanoutUserMentionNotifications({
            messageId: message.id,
            channelId: parsed.data.channelId,
            classId: channel.classId,
            isPrivateChannel: channel.isPrivate,
            senderId: socket.user.id,
            userIds: mentionedUserIds,
          });
        } catch (err) {
          console.error('[chat-handler] user mention fanout failed', err);
          // 알림 실패해도 메시지는 성공
        }
      }

      // 사이드바 멘션 카운트용 권위 신호 — 그룹/@user 수신자 합집합(발신자는 fanout에서 이미 제외).
      // @all은 큰 배열 대신 플래그, DM은 수신자 항상 카운트라 플래그.
      const broadcastMentionedUserIds = Array.from(new Set([...groupMentionedIds, ...userMentionedIds]));

      // 네이티브 푸시 — 인앱 알림을 받는 수신자(멘션/@all/DM 상대, 발신자 제외)에게 fire-and-forget 발송.
      // 푸시 실패가 메시지 fanout을 막거나 깨뜨리지 않도록 void + catch.
      // DM은 멘션이 없어도 상대 참가자에게 항상 푸시 — 모바일 푸시의 핵심 use case.
      // 채널 이름(dm:{a}:{b})에서 참가자 추출, 발신자 제외. Set으로 멘션과 중복 제거.
      const dmRecipientIds =
        channel.type === 'DM'
          ? getDmParticipants(channel.name).filter((id) => id !== socket.user.id)
          : [];
      // 이 채널을 '전체(ALL)'로 설정한 구독자 — 멘션 없어도 푸시(발신자 제외). @전체 fanout과 동일 패턴.
      const allSubRows = await prisma.channelNotificationSetting.findMany({
        where: { channelId: parsed.data.channelId, level: 'ALL', userId: { not: socket.user.id } },
        select: { userId: true },
      });
      const mentionRecipientIds = Array.from(
        new Set([...groupMentionedIds, ...userMentionedIds, ...allMentionedIds, ...dmRecipientIds]),
      );
      const pushRecipientIds = mergeAllSubscribers(mentionRecipientIds, allSubRows.map((r) => r.userId));
      // 발신자를 차단한 수신자는 멘션/푸시 대상에서 제외 (단일 쿼리 — @all 대량 멘션 N+1 회피)
      const blockedRows = pushRecipientIds.length
        ? await prisma.userBlock.findMany({
            where: { blockedId: socket.user.id, blockerId: { in: pushRecipientIds } },
            select: { blockerId: true },
          })
        : [];
      const blockedBySet = new Set(blockedRows.map((r) => r.blockerId));
      const finalPushIds = pushRecipientIds.filter((uid) => !blockedBySet.has(uid));
      // 이 채널을 '끄기(NONE)'로 설정한 수신자는 푸시 제외 (차단 필터와 동일하게 단일 쿼리)
      const mutedRows = finalPushIds.length
        ? await prisma.channelNotificationSetting.findMany({
            where: { channelId: parsed.data.channelId, userId: { in: finalPushIds }, level: 'NONE' },
            select: { userId: true },
          })
        : [];
      const notifyPushIds = excludeMutedRecipients(finalPushIds, new Set(mutedRows.map((r) => r.userId)));
      if (notifyPushIds.length > 0) {
        // 멘션/DM 수신자와 'ALL' 전용 구독자를 분리 — 제목("멘션했습니다" vs 일반)과 뱃지를 다르게.
        const mentionSet = new Set(mentionRecipientIds);
        const mentionPushIds = notifyPushIds.filter((id) => mentionSet.has(id));
        const allOnlyPushIds = notifyPushIds.filter((id) => !mentionSet.has(id));
        // 전체 fire-and-forget(푸시가 메시지 fanout을 막지 않도록). 토큰 조회는 sendPushToUsers가 1회 배치.
        void (async () => {
          // 뱃지 = 수신자별 미읽음 멘션 수(groupBy 1회).
          const unread = await prisma.notification.groupBy({
            by: ['userId'],
            where: { userId: { in: notifyPushIds }, isRead: false },
            _count: { _all: true },
          });
          const realUnread = new Map(unread.map((u) => [u.userId, u._count._all]));
          const base = {
            userName: socket.user.name,
            content: message.content,
            channelId: parsed.data.channelId,
            classId: channel.classId,
            isDirectMessage: channel.type === 'DM',
          };
          // 멘션/DM 그룹 — fanout이 notification 이미 생성, 없으면 기본 1(기존 동작).
          if (mentionPushIds.length > 0) {
            await sendPushToUsers(mentionPushIds, buildPushPayload({ ...base, mentioned: true }), realUnread);
          }
          // ALL 전용 그룹 — 일반 제목, 뱃지는 실제 미읽음(없으면 0 — 기존 뱃지를 1로 덮지 않음).
          if (allOnlyPushIds.length > 0) {
            const allBadge = new Map(allOnlyPushIds.map((id) => [id, realUnread.get(id) ?? 0]));
            await sendPushToUsers(allOnlyPushIds, buildPushPayload({ ...base, mentioned: false }), allBadge);
          }
        })().catch((e) => console.error('[push] send 실패', e));
      }

      const broadcastPayload = {
        id: message.id,
        channelId: message.channelId,
        classId: channel.classId,
        userId: socket.user.id,
        userName: socket.user.name,
        userAvatarUrl: message.user.avatarUrl,
        userRole: enrollment?.role ?? null,
        content: message.content,
        createdAt: message.createdAt.toISOString(),
        attachments: [] as { id: string; fileName: string; fileSize: number; mimeType: string; url: string }[],
        mentionedUserIds: broadcastMentionedUserIds,
        mentionsEveryone: hasAllMention,
        isDirectMessage: channel.type === 'DM',
      };

      chatMessagesCounter.inc({ status: 'success' });
      chatMessageLatency.observe(Date.now() - startTime);

      // ack 먼저 (클라이언트가 pendingMessages 매핑 저장)
      // userName/userAvatarUrl/userRole 포함 — 클라이언트의 낙관적 메시지 발신자 정보 race 보호
      ack?.({
        ok: true,
        messageId: message.id,
        userId: socket.user.id,
        userName: socket.user.name,
        userAvatarUrl: message.user.avatarUrl,
        userRole: enrollment?.role ?? null,
      });

      // 본인 제외 브로드캐스트 (본인은 ack에서 낙관적 메시지를 확정)
      // [임시 진단] 그 채널 room의 구독 소켓 수 — 수신자 구독 여부 확정용.
      const subRoom = io.sockets.adapter.rooms.get(`channel:${parsed.data.channelId}`);
      console.log(`[msg-debug] ch=${parsed.data.channelId} subscribers=${subRoom?.size ?? 0} from=${socket.user.id}`);
      socket.to(`channel:${parsed.data.channelId}`).emit('chat:message:received', broadcastPayload);
    } catch (err) {
      chatMessagesCounter.inc({ status: 'error' });
      console.error('chat:message:send error:', err);
      ack?.({ ok: false, error: 'Internal error' });
    }
  });

  // 메시지 수정
  socket.on('chat:message:edit', async (payload: unknown, ack?: (result: unknown) => void) => {
    const input = payload as { messageId?: string; content?: string };
    if (!input.messageId) {
      ack?.({ ok: false, error: 'messageId required' });
      return;
    }

    const parsed = EditMessageSchema.safeParse({ content: input.content });
    if (!parsed.success) {
      ack?.({ ok: false, error: 'Invalid content' });
      return;
    }

    try {
      const message = await prisma.message.findUnique({
        where: { id: input.messageId, deletedAt: null },
      });

      if (!message) {
        ack?.({ ok: false, error: 'Message not found' });
        return;
      }

      // 본인 메시지만 수정 가능
      if (message.userId !== socket.user.id) {
        ack?.({ ok: false, error: 'Not authorized' });
        return;
      }

      const updated = await prisma.message.update({
        where: { id: input.messageId },
        data: { content: parsed.data.content },
      });

      socket.to(`channel:${message.channelId}`).emit('chat:message:edited', {
        id: updated.id,
        channelId: updated.channelId,
        content: updated.content,
        updatedAt: updated.updatedAt.toISOString(),
      });

      ack?.({ ok: true });
    } catch (err) {
      console.error('chat:message:edit error:', err);
      ack?.({ ok: false, error: 'Internal error' });
    }
  });

  // 메시지 삭제
  socket.on('chat:message:delete', async (payload: unknown, ack?: (result: unknown) => void) => {
    const input = payload as { messageId?: string };
    if (!input.messageId) {
      ack?.({ ok: false, error: 'messageId required' });
      return;
    }

    try {
      const message = await prisma.message.findUnique({
        where: { id: input.messageId, deletedAt: null },
      });

      if (!message) {
        ack?.({ ok: false, error: 'Message not found' });
        return;
      }

      // 본인 메시지 또는 ADMIN, 또는 해당 채널 클래스의 관리역할(강사·보조강사·매니저) — web DELETE 라우트와 동일 정책
      const isOwner = message.userId === socket.user.id;
      let isPrivileged = socket.user.role === 'ADMIN';

      if (!isOwner && !isPrivileged) {
        const channel = await prisma.channel.findUnique({
          where: { id: message.channelId },
          select: { classId: true },
        });
        if (channel?.classId) {
          const enrollment = await prisma.enrollment.findUnique({
            where: { userId_classId: { userId: socket.user.id, classId: channel.classId } },
          });
          if (isManagementRole(enrollment?.role)) isPrivileged = true;
        }
      }

      if (!isOwner && !isPrivileged) {
        ack?.({ ok: false, error: 'Not authorized' });
        return;
      }

      // Soft delete
      await prisma.message.update({
        where: { id: input.messageId },
        data: { deletedAt: new Date() },
      });

      socket.to(`channel:${message.channelId}`).emit('chat:message:deleted', {
        id: message.id,
        channelId: message.channelId,
      });

      ack?.({ ok: true });
    } catch (err) {
      console.error('chat:message:delete error:', err);
      ack?.({ ok: false, error: 'Internal error' });
    }
  });

  // 타이핑 인디케이터 — 10초 후 자동 해제 (클라이언트 크래시 대비)
  const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();

  socket.on('chat:typing:start', (channelId: string) => {
    // rate limit (10초당 20개) — typing 은 fanout 만이지만 빈도 높아 spam 시 모든 채널
    // member 에게 push 되는 amplification.
    if (!rateLimit(`typing:${socket.user.id}`, 20, 10_000)) return;
    // volatile: 일시적 신호라 버퍼링/복구 대상에서 제외 — connectionStateRecovery가
    // 재접속 시 오래된 typing을 재생해 "입장만 해도 입력중"으로 보이던 버그 방지.
    socket.volatile.to(`channel:${channelId}`).emit('chat:typing', {
      channelId,
      userId: socket.user.id,
      userName: socket.user.name,
    });

    // 이전 타이머 클리어 후 10초 타임아웃 설정
    const key = `${socket.user.id}:${channelId}`;
    const prev = typingTimers.get(key);
    if (prev) clearTimeout(prev);
    typingTimers.set(key, setTimeout(() => {
      socket.volatile.to(`channel:${channelId}`).emit('chat:typing:stop', {
        channelId,
        userId: socket.user.id,
      });
      typingTimers.delete(key);
    }, 10000));
  });

  // 연결 해제 시 모든 타이핑 타이머 정리
  socket.on('disconnect', () => {
    for (const timer of typingTimers.values()) clearTimeout(timer);
    typingTimers.clear();
  });

  // 이모지 반응 (실시간 동기화)
  socket.on('chat:reaction:toggle', async (payload: unknown, ack?: (result: unknown) => void) => {
    const input = payload as { messageId?: string; emoji?: string };
    if (!input.messageId || !input.emoji) {
      ack?.({ ok: false, error: 'Invalid payload' });
      return;
    }

    try {
      const message = await prisma.message.findUnique({
        where: { id: input.messageId, deletedAt: null },
        select: { channelId: true },
      });
      if (!message) { ack?.({ ok: false, error: 'Message not found' }); return; }

      // 토글: 존재하면 삭제, 없으면 추가
      const existing = await prisma.reaction.findUnique({
        where: { messageId_userId_emoji: { messageId: input.messageId, userId: socket.user.id, emoji: input.emoji } },
      });

      if (existing) {
        await prisma.reaction.delete({ where: { id: existing.id } });
      } else {
        await prisma.reaction.create({ data: { messageId: input.messageId, userId: socket.user.id, emoji: input.emoji } });
      }

      // 해당 채널의 모든 멤버에게 알림 (sender 포함 — 반응은 자기 화면도 갱신)
      io.to(`channel:${message.channelId}`).emit('chat:reaction:updated', {
        messageId: input.messageId,
        channelId: message.channelId,
      });

      ack?.({ ok: true, action: existing ? 'removed' : 'added' });
    } catch (err) {
      console.error('chat:reaction:toggle error:', err);
      ack?.({ ok: false, error: 'Internal error' });
    }
  });

  // DM 생성 알림 → 상대방의 사이드바 DM 목록 갱신
  socket.on('dm:created', (data: { targetUserId: string; channelId: string }) => {
    if (!data?.targetUserId || typeof data.targetUserId !== 'string') return;
    if (!data?.channelId || typeof data.channelId !== 'string') return;
    io.to(`user:${data.targetUserId}`).emit('dm:created', { channelId: data.channelId });
    // 양측 소켓을 DM room에 즉시 구독 (auto-join은 연결 시점 기준이라 신규 DM 누락 방지).
    io.in(`user:${data.targetUserId}`).socketsJoin(`channel:${data.channelId}`);
    io.in(`user:${socket.user.id}`).socketsJoin(`channel:${data.channelId}`);
  });

  // 핀 변경 알림 (클라이언트가 REST 성공 후 emit)
  socket.on('chat:pin:changed', (channelId: string) => {
    if (!channelId || typeof channelId !== 'string') return;
    io.to(`channel:${channelId}`).emit('chat:pin:changed', { channelId });
  });

  // 스레드 답글 알림 (클라이언트가 REST 성공 후 emit)
  socket.on('chat:thread:replied', (data: { channelId: string; parentMessageId: string }) => {
    if (!data?.channelId || !data?.parentMessageId) return;
    socket.to(`channel:${data.channelId}`).emit('chat:thread:replied', {
      channelId: data.channelId,
      parentMessageId: data.parentMessageId,
    });
  });

  // 채널 생성/삭제 알림 — 같은 클래스의 등록 사용자에게만 전송
  socket.on('channel:created', async (data: { classId: string; channel: unknown }) => {
    try {
      if (!data?.classId || typeof data.classId !== 'string') return;
      const ch = data.channel as { id?: string; isPrivate?: boolean } | null;
      const channelId = typeof ch?.id === 'string' ? ch.id : null;
      // 공개 채널만 클래스 전원 room 구독 (비공개는 channel:member:added 경로로만 — 미초대자 노출 방지).
      const isPublic = channelId !== null && ch?.isPrivate === false;
      const enrollments = await prisma.enrollment.findMany({
        where: { classId: data.classId },
        select: { userId: true },
      });
      for (const e of enrollments) {
        if (e.userId !== socket.user.id) {
          io.to(`user:${e.userId}`).emit('channel:created', data);
          if (isPublic) io.in(`user:${e.userId}`).socketsJoin(`channel:${channelId}`);
        }
      }
      if (isPublic) socket.join(`channel:${channelId}`);
    } catch (err) {
      console.error('[chat-handler] channel:created failed', err);
    }
  });

  socket.on('channel:deleted', async (data: { classId: string; channelId: string }) => {
    try {
      if (!data?.classId || typeof data.classId !== 'string' || !data?.channelId || typeof data.channelId !== 'string') return;
      const enrollments = await prisma.enrollment.findMany({
        where: { classId: data.classId },
        select: { userId: true },
      });
      for (const e of enrollments) {
        if (e.userId !== socket.user.id) {
          io.to(`user:${e.userId}`).emit('channel:deleted', data);
        }
      }
      // 삭제된 채널 room에서 전 소켓 leave.
      io.in(`channel:${data.channelId}`).socketsLeave(`channel:${data.channelId}`);
    } catch (err) {
      console.error('[chat-handler] channel:deleted failed', err);
    }
  });

  // 비공개 채널 멤버 초대 알림 — 초대된 사용자에게 채널 목록 갱신 신호 + room 구독
  socket.on('channel:member:added', (data: { classId: string; channelId: string; userId: string; channel: unknown }) => {
    if (!data?.userId || typeof data.userId !== 'string') return;
    io.to(`user:${data.userId}`).emit('channel:created', { classId: data.classId, channel: data.channel });
    if (typeof data.channelId === 'string') {
      io.in(`user:${data.userId}`).socketsJoin(`channel:${data.channelId}`);
    }
  });
}
