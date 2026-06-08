import type { Server } from 'socket.io';
import { SendMessageSchema, EditMessageSchema, isManagementRole, canAccessChannelContent, parseContentMentions, resolveMentionedGroupIds, scanProfanity, buildReplyPreview } from '@campfire/shared';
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
import { dispatchMentionPush } from '../lib/push/dispatch-mention-push.js';
import { isBlockedBy } from '../lib/blocks.js';
import { notifyProfanity } from '../lib/moderation/notify-profanity.js';
import { maybeReplyAsAlex } from './alex-reply.js';

// 답장 참조 DTO — REST 라우트(messages/route.ts)와 동일 shape. 삭제 부모는 본문 비우고 isDeleted=true.
type ReplyToDto = { id: string; userName: string; preview: string; hasAttachment: boolean; isDeleted: boolean } | null;
function toReplyToDto(
  r: { id: string; content: string; deletedAt: Date | null; user: { name: string }; _count: { attachments: number } } | null | undefined,
): ReplyToDto {
  if (!r) return null;
  if (r.deletedAt != null) return { id: r.id, userName: r.user.name, preview: '', hasAttachment: false, isDeleted: true };
  return { id: r.id, userName: r.user.name, preview: buildReplyPreview(r.content), hasAttachment: r._count.attachments > 0, isDeleted: false };
}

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

      // 그룹 mention 검증 — content에서 @@slug(레거시) + id 임베드(신규) 모두 추출 (소켓/REST 공용 파서).
      // 클라이언트가 명시적 mentionedGroupIds 보내면 합집합. 같은 클래스 그룹만 허용.
      const { groupSlugs: slugsFromContent, groupIds: idsFromContent } = parseContentMentions(parsed.data.content);
      const explicitGroupIds = parsed.data.mentionedGroupIds ?? [];
      const validGroupIds = await resolveMentionedGroupIds(prisma, channel.classId, {
        slugs: slugsFromContent,
        ids: [...idsFromContent, ...explicitGroupIds],
      });

      // 사용자(@) mention — 에디터 멘션 노드 id. 본문엔 @이름만 직렬화되므로 id로 별도 전달받음.
      // 본인(보낸이)은 멘션 대상에서 제외. 가시성 검증은 fanout에서.
      let mentionedUserIds = Array.from(new Set(parsed.data.mentionedUserIds ?? [])).filter(
        (id) => id !== socket.user.id,
      );

      const mentionsData = [
        ...validGroupIds.map((groupId) => ({ type: 'group' as const, groupId })),
        ...mentionedUserIds.map((userId) => ({ type: 'user' as const, userId })),
      ];

      // 답장 — 부모 메시지가 같은 채널·미삭제일 때만 인용 수락. 아니면 일반 메시지로 폴백(에러 X). (REST 라우트와 동일 규칙)
      let replyToId: string | null = null;
      let replyParentAuthorId: string | null = null;
      if (parsed.data.replyToId) {
        const parent = await prisma.message.findUnique({
          where: { id: parsed.data.replyToId },
          select: { id: true, channelId: true, deletedAt: true, userId: true },
        });
        if (parent && parent.channelId === parsed.data.channelId && parent.deletedAt == null) {
          replyToId = parent.id;
          replyParentAuthorId = parent.userId;
        }
      }

      const { masked, matches } = scanProfanity(parsed.data.content);

      const message = await prisma.message.create({
        data: {
          channelId: parsed.data.channelId,
          userId: socket.user.id,
          content: masked,
          mentions: mentionsData.length > 0 ? mentionsData : undefined,
          ...(replyToId ? { replyToId } : {}),
        },
        include: {
          user: { select: { avatarUrl: true } },
          replyTo: { select: { id: true, content: true, deletedAt: true, user: { select: { name: true } }, _count: { select: { attachments: true } } } },
        },
      });

      if (matches.length > 0) {
        notifyProfanity({
          userId: socket.user.id,
          authorName: socket.user.name,
          channelName: channel.name,
          classId: channel.classId,
          channelId: parsed.data.channelId,
          channelType: channel.type,
          messageId: message.id,
          original: parsed.data.content,
          matches,
        });
      }

      // 그룹 mention 알림 fanout — 그룹 멤버 ∩ 채널 가시 사용자.
      // private 채널은 ChannelMember 또는 관리역할(INSTRUCTOR/ASSISTANT/MANAGER)/ADMIN만 가시. public 채널은 enrollment.
      // 그룹 멤버 list에서 본인(보낸이) 제외 + 가시 권한 있는 멤버에만 notification 생성.
      // 브로드캐스트 mentionedUserIds용 — fanout이 채널 가시성으로 필터한 수신자 id.
      let groupMentionedIds: string[] = [];
      let userMentionedIds: string[] = [];
      let allMentionedIds: string[] = [];
      // 사이드바 멘션 카운트용 권위 신호 — 그룹/@user 수신자 합집합(발신자는 fanout에서 이미 제외).
      let broadcastMentionedUserIds: string[] = [];
      // @all 플래그 — 브로드캐스트 페이로드용. LECTURE는 알림/푸시를 보내지 않으므로 항상 false.
      let hasAllMention = false;

      // LECTURE 채널(라이브성)은 Notification row·네이티브 푸시를 만들지 않는다.
      // 메시지 영속화·룸 브로드캐스트는 가드 밖에서 그대로 수행되어 실시간 전달은 유지된다.
      // (클라 하이라이트는 본문 파생, 뱃지는 이미 LECTURE 제외 — 빈 mention 페이로드가 정상.)
      if (channel.type !== 'LECTURE') {
      // 답장 원작성자를 멘션 수신자로 합집합(자기 답장 제외, 중복은 Set이 흡수) → user mention fanout(in-app)·
      // dispatchMentionPush(네이티브 푸시) 둘 다 커버. mentionsData(저장)는 건드리지 않는다(답장은 멘션 노드가 아님).
      // DM은 제외: 상대는 dmRecipientIds로 이미 푸시되고 DM은 인앱 Notification 행을 안 씀(크로스클래스 DM 불일치 방지).
      if (replyParentAuthorId && replyParentAuthorId !== socket.user.id && channel.type !== 'DM') {
        mentionedUserIds = Array.from(new Set([...mentionedUserIds, replyParentAuthorId]));
      }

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
      hasAllMention = parseContentMentions(parsed.data.content).mentionsEveryone;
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

      // @all은 큰 배열 대신 플래그, DM은 수신자 항상 카운트라 플래그.
      broadcastMentionedUserIds = Array.from(new Set([...groupMentionedIds, ...userMentionedIds]));

      // 네이티브 푸시 — 인앱 알림을 받는 수신자(멘션/@all/DM 상대, 발신자 제외)에게 fire-and-forget 발송.
      // 푸시 실패가 메시지 fanout을 막거나 깨뜨리지 않도록 void + catch.
      // DM은 멘션이 없어도 상대 참가자에게 항상 푸시 — 모바일 푸시의 핵심 use case.
      // 채널 이름(dm:{a}:{b})에서 참가자 추출, 발신자 제외. Set으로 멘션과 중복 제거.
      const dmRecipientIds =
        channel.type === 'DM'
          ? getDmParticipants(channel.name).filter((id) => id !== socket.user.id)
          : [];
      // ALL-구독·차단·끄기·뱃지 계산은 REST 경로와 공유하는 dispatchMentionPush로 일원화(경로 분기 방지).
      const mentionRecipientIds = Array.from(
        new Set([...groupMentionedIds, ...userMentionedIds, ...allMentionedIds, ...dmRecipientIds]),
      );
      void dispatchMentionPush({
        channelId: parsed.data.channelId,
        senderId: socket.user.id,
        senderName: socket.user.name,
        content: message.content,
        classId: channel.classId,
        isDirectMessage: channel.type === 'DM',
        mentionRecipientIds,
      }).catch((e) => console.error('[push] send 실패', e));
      } // end: LECTURE 채널은 멘션 fanout·푸시 skip (영속화·브로드캐스트는 아래에서 계속)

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
        replyTo: toReplyToDto(message.replyTo),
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
        replyTo: toReplyToDto(message.replyTo),
      });

      // 본인 제외 브로드캐스트 (본인은 ack에서 낙관적 메시지를 확정)
      socket.to(`channel:${parsed.data.channelId}`).emit('chat:message:received', broadcastPayload);

      // ALEX(AI 튜터) DM 자동응답 — ALEX와의 DM일 때만 동작(내부에서 게이트). fire-and-forget.
      maybeReplyAsAlex({
        io,
        channel: { type: channel.type, name: channel.name, classId: channel.classId },
        channelId: parsed.data.channelId,
        senderId: socket.user.id,
        senderName: socket.user.name,
        content: parsed.data.content,
        contextClassId: parsed.data.contextClassId,
      });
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
        include: { channel: { select: { classId: true, type: true, name: true } } },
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

      const { masked, matches } = scanProfanity(parsed.data.content);

      const updated = await prisma.message.update({
        where: { id: input.messageId },
        data: { content: masked },
      });

      if (matches.length > 0) {
        notifyProfanity({
          userId: socket.user.id,
          authorName: socket.user.name,
          channelName: message.channel.name,
          classId: message.channel.classId,
          channelId: message.channelId,
          channelType: message.channel.type,
          messageId: updated.id,
          original: parsed.data.content,
          matches,
        });
      }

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

  // 타이핑 종료 — 클라가 전송/blur/유휴 시 보내는 명시적 stop을 방에 중계(이 핸들러가 없어
  // 수신자가 만료까지 대기하던 버그). 백스톱 타이머도 정리. start와 동일하게 volatile.
  socket.on('chat:typing:stop', (channelId: string) => {
    if (typeof channelId !== 'string' || channelId.length === 0) return;
    const key = `${socket.user.id}:${channelId}`;
    const prev = typingTimers.get(key);
    if (prev) { clearTimeout(prev); typingTimers.delete(key); }
    socket.volatile.to(`channel:${channelId}`).emit('chat:typing:stop', {
      channelId,
      userId: socket.user.id,
    });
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
  socket.on('dm:created', async (data: { targetUserId: string; channelId: string }) => {
    if (!data?.targetUserId || typeof data.targetUserId !== 'string') return;
    if (!data?.channelId || typeof data.channelId !== 'string') return;
    // 서버측 재인가 — 클라가 보낸 channelId를 신뢰해 임의 채널 room에 force-join하던 IDOR 차단.
    // 실제 DM 채널이고, 호출자와 대상이 모두 그 DM의 참가자일 때만 알림/구독.
    const channel = await prisma.channel.findUnique({
      where: { id: data.channelId },
      select: { type: true, name: true },
    });
    if (!channel || channel.type !== 'DM') return;
    if (!isDmParticipant(channel.name, socket.user.id)) return;
    if (!isDmParticipant(channel.name, data.targetUserId)) return;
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
  socket.on('channel:member:added', async (data: { classId: string; channelId: string; userId: string; channel: unknown }) => {
    if (!data?.userId || typeof data.userId !== 'string') return;
    if (!data?.channelId || typeof data.channelId !== 'string') return;
    // 서버측 재인가 — 클라가 보낸 userId/channelId를 신뢰해 임의 사용자를 임의 채널 room에
    // force-join하던 IDOR 차단. 대상 사용자가 실제로 그 채널 접근 권한이 있을 때만 알림/구독.
    const channel = await prisma.channel.findUnique({
      where: { id: data.channelId },
      select: { classId: true, type: true, name: true, isPrivate: true },
    });
    if (!channel || channel.type === 'DM') return;
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: data.userId, classId: channel.classId } },
    });
    if (!enrollment) return;
    const targetUser = await prisma.user.findUnique({ where: { id: data.userId }, select: { globalRole: true } });
    const allowed = await canAccessChannelContent({
      prisma,
      channelId: data.channelId,
      userId: data.userId,
      enrollment,
      userRole: targetUser?.globalRole,
    });
    if (!allowed) return;
    io.to(`user:${data.userId}`).emit('channel:created', { classId: data.classId, channel: data.channel });
    io.in(`user:${data.userId}`).socketsJoin(`channel:${data.channelId}`);
  });
}
