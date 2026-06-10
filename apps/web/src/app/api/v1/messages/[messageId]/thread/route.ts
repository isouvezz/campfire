import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { computeThreadReplyRecipients, computeRootMentionFollowers } from '@/lib/notification-recipients';
import { getEmitter, emitMentionPush } from '@/lib/socket-emitter';
import { fanoutGroupMentions, fanoutUserMentions, fanoutAllMentions } from '@/lib/mention-fanout';
import { isManagementRole, mentionLinksToPlainText, parseContentMentions, resolveMentionedGroupIds } from '@campfire/shared';
import { canAccessChannelContent } from '@/lib/permissions/channel-access';
import { isDmParticipant } from '@/app/api/v1/dm/_lib';
import { getMaxUploadSizeBytes } from '@/lib/system-settings';
import { buildClassRoleMap, serializeMessageAuthor } from '@/lib/message-author';
import { isAllowedAttachmentUrl } from '@/lib/attachment-url';

// 스레드 메시지 목록 조회
export const GET = withErrorHandler(async (req: NextRequest, { params }: { params: Promise<{ messageId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { messageId } = await params;
  const searchParams = req.nextUrl.searchParams;
  const cursor = searchParams.get('cursor') ?? undefined;
  const limit = Math.min(Math.max(parseInt(searchParams.get('limit') ?? '50', 10) || 50, 1), 100);

  // 부모 메시지 확인 (guard용 + 응답 DTO용 필드 함께 조회)
  const parent = await prisma.message.findUnique({
    where: { id: messageId, deletedAt: null },
    select: {
      id: true,
      channelId: true,
      threadId: true,
      content: true,
      createdAt: true,
      updatedAt: true,
      channel: { select: { classId: true, isPrivate: true } },
      user: { select: { id: true, name: true, avatarUrl: true, globalRole: true } },
      attachments: { select: { id: true, fileName: true, fileSize: true, mimeType: true, url: true } },
      reactions: { select: { emoji: true, userId: true, user: { select: { name: true } } }, orderBy: { createdAt: 'asc' } },
    },
  });

  if (!parent) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Message not found' } }, { status: 404 });
  }

  // enrollment 확인
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: parent.channel.classId } },
  });

  if (!enrollment && session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  if (parent.channel.isPrivate && !isManagementRole(enrollment?.role) && session.user.role !== 'ADMIN') {
    const member = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId: parent.channelId, userId: session.user.id } },
    });
    if (!member) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a member' } }, { status: 403 });
    }
  }

  const replies = await prisma.message.findMany({
    where: { threadId: messageId, deletedAt: null },
    orderBy: { createdAt: 'asc' },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: {
      user: { select: { id: true, name: true, avatarUrl: true, globalRole: true } },
      attachments: { select: { id: true, fileName: true, fileSize: true, mimeType: true, url: true } },
      reactions: { select: { emoji: true, userId: true, user: { select: { name: true } } }, orderBy: { createdAt: 'asc' } },
    },
  });

  const hasMore = replies.length > limit;
  const items = hasMore ? replies.slice(0, limit) : replies;

  // 답글 수
  const replyCount = await prisma.message.count({
    where: { threadId: messageId, deletedAt: null },
  });

  // 작성자 클래스 역할 배치 조회 (이름 색상용) — 부모 작성자 포함. 공유 단일 출처.
  const roleMap = await buildClassRoleMap(
    parent.channel.classId,
    [...new Set([parent.user.id, ...items.map((m) => m.user.id)])],
  );

  type RawMsg = {
    id: string;
    channelId: string;
    threadId: string | null;
    content: string;
    createdAt: Date;
    updatedAt: Date;
    user: { id: string; name: string; avatarUrl: string | null; globalRole: string };
    attachments: { id: string; fileName: string; fileSize: number; mimeType: string; url: string }[];
    reactions: { emoji: string; userId: string; user: { name: string } }[];
  };

  const viewerId = session.user.id;

  function serializeMsg(m: RawMsg) {
    const reactionMap = new Map<string, { count: number; users: string[]; reacted: boolean }>();
    for (const r of m.reactions) {
      const entry = reactionMap.get(r.emoji) ?? { count: 0, users: [], reacted: false };
      entry.count++;
      entry.users.push(r.user.name);
      if (r.userId === viewerId) entry.reacted = true;
      reactionMap.set(r.emoji, entry);
    }
    const reactions = Array.from(reactionMap.entries()).map(([emoji, info]) => ({
      emoji, count: info.count, users: info.users, reacted: info.reacted,
    }));
    return {
      id: m.id,
      channelId: m.channelId,
      threadId: m.threadId,
      ...serializeMessageAuthor(m.user, roleMap),
      content: m.content,
      createdAt: m.createdAt.toISOString(),
      updatedAt: m.updatedAt.toISOString(),
      attachments: m.attachments,
      reactions,
    };
  }

  const data = items.map(serializeMsg);
  const parentDto = serializeMsg(parent);

  return NextResponse.json({
    parent: parentDto,
    data,
    meta: {
      replyCount,
      pagination: {
        nextCursor: hasMore && items.length > 0 ? items[items.length - 1]!.id : null,
        hasMore,
      },
    },
  });
});

// 스레드에 답글 작성
export const POST = withErrorHandler(async (req: Request, { params }: { params: Promise<{ messageId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { messageId } = await params;
  const body = (await req.json()) as { content?: string; attachments?: { fileName: string; fileSize: number; mimeType: string; url: string }[]; mentionedUserIds?: string[] };

  if (!body.content || body.content.length === 0 || body.content.length > 2000) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Content must be 1-2000 characters' } }, { status: 400 });
  }

  // 부모 메시지 확인 (알림 payload용 user.name까지 한 번에 fetch — 라인 144 재 fetch 제거)
  const parent = await prisma.message.findUnique({
    where: { id: messageId, deletedAt: null },
    select: { channelId: true, id: true, mentions: true, user: { select: { name: true } } },
  });

  if (!parent) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Parent message not found' } }, { status: 404 });
  }

  // 채널 접근 권한 확인 — DM/private 채널 비참가자가 thread reply 로 침투 가능했음.
  const channel = await prisma.channel.findUnique({
    where: { id: parent.channelId },
    select: { classId: true, type: true, name: true, isPrivate: true, allowManagerBypass: true },
  });

  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  let enrollment: { role: 'STUDENT' | 'MENTOR' | 'ASSISTANT' | 'INSTRUCTOR' | 'MANAGER' } | null = null;
  if (channel.type === 'DM') {
    if (!isDmParticipant(channel.name, session.user.id)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a DM participant' } }, { status: 403 });
    }
  } else {
    enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
      select: { role: true },
    });
    if (!enrollment) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
    }
    const allowed = await canAccessChannelContent({
      channelId: parent.channelId,
      userId: session.user.id,
      classId: channel.classId,
      enrollment,
      userRole: session.user.role,
      channel: { isPrivate: channel.isPrivate, allowManagerBypass: channel.allowManagerBypass },
    });
    if (!allowed) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a member of this private channel' } }, { status: 403 });
    }
  }

  const rawAttachments = body.attachments;
  // 실제 파일은 /api/v1/upload에서 cap됨 — 이건 client가 보낸 metadata 보호 cap (메인 메시지와 동일)
  const maxFileSize = await getMaxUploadSizeBytes();
  const attachmentData = rawAttachments?.map((a) => {
    if (!isAllowedAttachmentUrl(a.url)) return null;
    return {
      fileName: String(a.fileName ?? '').slice(0, 255),
      fileSize: Math.min(Math.max(Number(a.fileSize) || 0, 0), maxFileSize),
      mimeType: String(a.mimeType ?? 'application/octet-stream').slice(0, 127),
      url: a.url,
    };
  }).filter((a): a is NonNullable<typeof a> => a !== null);

  // 멘션 파싱 — 정규 메시지 경로(channels/[channelId]/messages)와 동일 규칙.
  // 본문 @@slug(레거시)+id 임베드(신규) 파싱 + 클라가 보낸 @user id. 본인 제외.
  const { groupSlugs, groupIds: idsFromContent, mentionsEveryone } = parseContentMentions(body.content);
  const validGroupIds = await resolveMentionedGroupIds(prisma, channel.classId, {
    slugs: groupSlugs,
    ids: idsFromContent,
  });
  const mentionedUserIds = Array.from(new Set(body.mentionedUserIds ?? [])).filter((id) => id !== session.user.id);
  const mentionsData = [
    ...validGroupIds.map((groupId) => ({ type: 'group' as const, groupId })),
    ...mentionedUserIds.map((userId) => ({ type: 'user' as const, userId })),
  ];

  const reply = await prisma.message.create({
    data: {
      channelId: parent.channelId,
      userId: session.user.id,
      threadId: parent.id,
      content: body.content,
      mentions: mentionsData.length > 0 ? mentionsData : undefined,
      ...(attachmentData && attachmentData.length > 0 ? {
        attachments: { create: attachmentData.map((a) => ({ fileName: a.fileName, fileSize: a.fileSize, mimeType: a.mimeType, url: a.url })) },
      } : {}),
    },
    include: {
      user: { select: { id: true, name: true, avatarUrl: true } },
      attachments: { select: { id: true, fileName: true, fileSize: true, mimeType: true, url: true } },
    },
  });

  // 스레드 답글 알림 처리 (비동기, 실패해도 응답에 영향 없음)
  void (async () => {
    try {
      // 1) 멘션 fanout — 답글 본문의 @user·@group·@all로 USER/GROUP_MENTION 인앱 알림 생성.
      //    정규 메시지 경로와 동일 헬퍼라 "내 알림" 멘션 피드(threadId 무관 조회)에 그대로 노출된다.
      //    LECTURE(라이브형)는 정규 경로와 동일하게 멘션 fanout/푸시 skip.
      let mentionNotifiedIds: string[] = [];
      if (channel.type !== 'LECTURE') {
        const fanoutCtx = {
          messageId: reply.id,
          channelId: parent.channelId,
          classId: channel.classId,
          isPrivateChannel: channel.isPrivate,
          senderId: session.user.id,
        };
        const [groupIds, userIds] = await Promise.all([
          fanoutGroupMentions(fanoutCtx, validGroupIds),
          fanoutUserMentions(fanoutCtx, mentionedUserIds),
        ]);
        const allIds = mentionsEveryone ? await fanoutAllMentions(fanoutCtx) : [];
        mentionNotifiedIds = Array.from(new Set([...groupIds, ...userIds, ...allIds]));

        // 네이티브 푸시 — 멘션 대상만. 스레드 답글이므로 채널 ALL-구독자 푸시는 제외(skipAllSubscribers).
        if (mentionNotifiedIds.length > 0) {
          void emitMentionPush({
            channelId: parent.channelId,
            senderId: session.user.id,
            senderName: session.user.name ?? '',
            content: reply.content,
            classId: channel.classId,
            isDirectMessage: channel.type === 'DM',
            mentionRecipientIds: mentionNotifiedIds,
            skipAllSubscribers: true,
          }).catch((err) => console.error('[thread POST] push delegate failed:', err));
        }
      }

      // 2) THREAD_REPLY 알림 — 참여자(parent 작성자+기존 답글러) + root 멘션 팔로워(@user/@group, @all 제외).
      //    이번 답글로 멘션 알림을 이미 받은 사람은 제외(멘션이 우선, 중복 알림 방지).
      const rootFollowers = await computeRootMentionFollowers(parent.mentions, session.user.id);
      const mentionedSet = new Set(mentionNotifiedIds);
      const recipients = (await computeThreadReplyRecipients(parent.id, session.user.id, parent.channelId, rootFollowers))
        .filter((uid) => !mentionedSet.has(uid));
      if (recipients.length === 0) return;

      const notifications = await prisma.$transaction(
        recipients.map((userId) =>
          prisma.notification.create({
            data: {
              userId,
              type: 'THREAD_REPLY',
              messageId: reply.id,
              channelId: reply.channelId,
              classId: channel.classId ?? null,
            },
          }),
        ),
      );

      const emitter = await getEmitter();
      // 멘션 임베드 링크(`[@이름](mention:id)`)를 평문(`@이름`)으로 환원 후 자른다.
      // 변환을 자르기 *전*에 해야 링크가 중간에 잘려 깨진 문법이 새어 나오지 않는다.
      const replyPreview = mentionLinksToPlainText(reply.content).slice(0, 80);

      for (const notification of notifications) {
        const payload = {
          notificationId: notification.id,
          messageId: reply.id,
          parentMessageId: parent.id,
          channelId: reply.channelId,
          classId: channel.classId ?? null,
          channelType: channel.type,
          parentAuthorName: parent.user.name,
          replyAuthor: {
            id: session.user.id,
            name: session.user.name ?? '',
            avatarUrl: reply.user.avatarUrl ?? null,
          },
          replyPreview,
          createdAt: reply.createdAt.toISOString(),
        };
        emitter.to(`user:${notification.userId}`).emit('chat:thread:reply', payload);
      }
    } catch (err) {
      console.error('[thread-reply-notification]', err);
    }
  })();

  return NextResponse.json({
    data: {
      id: reply.id,
      channelId: reply.channelId,
      threadId: reply.threadId,
      userId: reply.user.id,
      userName: reply.user.name,
      userAvatarUrl: reply.user.avatarUrl,
      content: reply.content,
      createdAt: reply.createdAt.toISOString(),
      updatedAt: reply.updatedAt.toISOString(),
      attachments: reply.attachments,
      reactions: [],
    },
  }, { status: 201 });
});
