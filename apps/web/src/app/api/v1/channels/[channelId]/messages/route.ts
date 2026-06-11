import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { SendMessageSchema, isLectureModerator, isManagementRole, parseContentMentions, resolveMentionedGroupIds, serializePoll, scanProfanity } from '@campfire/shared';
import { withErrorHandler } from '@/lib/api-error';
import { getEmitter, emitMentionPush } from '@/lib/socket-emitter';
import { getMaxUploadSizeBytes } from '@/lib/system-settings';
import { canAccessChannelContent } from '@/lib/permissions/channel-access';
import { isDmParticipant, parseDmOtherUserId } from '@/app/api/v1/dm/_lib';
import { buildClassRoleMap, serializeMessageAuthor } from '@/lib/message-author';
import { isAllowedAttachmentUrl } from '@/lib/attachment-url';
import { fanoutGroupMentions, fanoutUserMentions, fanoutAllMentions } from '@/lib/mention-fanout';
import { getBlockedUserIds } from '@/lib/blocks';
import { notifyProfanity } from '@/lib/moderation/notify-profanity';
import { replyToSelect, toReplyToDto } from '@/lib/reply-dto';

export const GET = withErrorHandler(async (req: NextRequest, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId } = await params;
  const searchParams = req.nextUrl.searchParams;
  const cursor = searchParams.get('cursor') ?? undefined;
  const limit = Math.min(Math.max(parseInt(searchParams.get('limit') ?? '50', 10) || 50, 1), 100);

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { classId: true, isPrivate: true, type: true, name: true },
  });

  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  // DM은 클래스 enrollment가 아니라 참가자 여부로 접근 결정. DM 채널의 classId는 발신자의 임의
  // 첫 클래스라, 수신자가 그 클래스에 없어도 정당한 참가자다. (형제 라우트 read/thread/context와 동일 분기)
  if (channel.type === 'DM') {
    if (!isDmParticipant(channel.name, session.user.id)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a participant' } }, { status: 403 });
    }
  } else {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    });
    if (!enrollment) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
    }
    const allowed = await canAccessChannelContent({
      channelId, userId: session.user.id, classId: channel.classId,
      enrollment, userRole: session.user.role,
    });
    if (!allowed) {
      return NextResponse.json(
        { error: { code: 'FORBIDDEN', message: 'Not a member of this private channel' } },
        { status: 403 },
      );
    }
  }

  // 차단한 사용자의 메시지는 조회에서 제외. 차단 0명이면 where에 영향 없음.
  const blockedUserIds = await getBlockedUserIds(session.user.id);

  const messages = await prisma.message.findMany({
    where: {
      channelId,
      deletedAt: null,
      threadId: null,
      ...(blockedUserIds.length ? { userId: { notIn: blockedUserIds } } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: {
      user: { select: { id: true, name: true, globalRole: true, avatarUrl: true } },
      attachments: { select: { id: true, fileName: true, fileSize: true, mimeType: true, url: true } },
      reactions: { select: { emoji: true, userId: true, user: { select: { name: true } } }, orderBy: { createdAt: 'asc' } },
      poll: { include: { options: { include: { votes: { select: { userId: true, user: { select: { id: true, name: true } } } } } } } },
      replyTo: { select: replyToSelect },
      _count: { select: { replies: { where: { deletedAt: null } } } },
    },
  });

  const hasMore = messages.length > limit;
  const items = hasMore ? messages.slice(0, limit) : messages;

  // 유저별 클래스 역할 배치 조회 (DM 제외) — 모든 메시지 엔드포인트 공유 단일 출처.
  const roleMap = await buildClassRoleMap(channel.classId, [...new Set(items.map((m) => m.user.id))]);

  // 스레드 요약 배치: 로드된 메시지의 답글 참여자(최대 3, 중복 제거)·마지막 답글 시각
  const parentIds = items.map((m) => m.id);
  const threadSummary = new Map<string, { lastReplyAt: string; participants: { id: string; name: string; avatarUrl: string | null }[] }>();
  if (parentIds.length > 0) {
    const threadReplies = await prisma.message.findMany({
      where: { threadId: { in: parentIds }, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { threadId: true, createdAt: true, user: { select: { id: true, name: true, avatarUrl: true } } },
    });
    for (const r of threadReplies) {
      if (!r.threadId) continue;
      const cur = threadSummary.get(r.threadId) ?? { lastReplyAt: '', participants: [] };
      cur.lastReplyAt = r.createdAt.toISOString();
      if (cur.participants.length < 3 && !cur.participants.some((p) => p.id === r.user.id)) {
        cur.participants.push({ id: r.user.id, name: r.user.name, avatarUrl: r.user.avatarUrl });
      }
      threadSummary.set(r.threadId, cur);
    }
  }

  const data = items.map((m) => {
    // 반응 집계
    const reactionMap = new Map<string, { count: number; users: string[]; reacted: boolean }>();
    for (const r of m.reactions) {
      const entry = reactionMap.get(r.emoji) ?? { count: 0, users: [], reacted: false };
      entry.count++;
      entry.users.push(r.user.name);
      if (r.userId === session.user.id) entry.reacted = true;
      reactionMap.set(r.emoji, entry);
    }
    const reactions = Array.from(reactionMap.entries()).map(([emoji, info]) => ({
      emoji, count: info.count, users: info.users, reacted: info.reacted,
    }));

    return {
      id: m.id,
      channelId: m.channelId,
      ...serializeMessageAuthor(m.user, roleMap),
      content: m.content,
      createdAt: m.createdAt.toISOString(),
      updatedAt: m.updatedAt.toISOString(),
      replyCount: m._count.replies,
      attachments: m.attachments,
      reactions,
      threadLastReplyAt: threadSummary.get(m.id)?.lastReplyAt ?? null,
      threadParticipants: threadSummary.get(m.id)?.participants ?? [],
      pinnedAt: m.pinnedAt ? m.pinnedAt.toISOString() : null,
      poll: m.poll ? serializePoll({ ...m.poll, createdById: m.poll.createdById }, session.user.id) : undefined,
      replyTo: toReplyToDto(m.replyTo),
    };
  });

  return NextResponse.json({
    data,
    meta: {
      pagination: {
        nextCursor: hasMore && items.length > 0 ? items[items.length - 1]!.id : null,
        hasMore,
      },
    },
  });
});

export const POST = withErrorHandler(async (req: Request, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId } = await params;
  const body: unknown = await req.json();
  const parsed = SendMessageSchema.safeParse({ ...body as Record<string, unknown>, channelId });

  if (!parsed.success) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid input', details: parsed.error.flatten() } }, { status: 400 });
  }

  if (parsed.data.content.length > 2000) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: '메시지는 2000자 이내여야 합니다' } },
      { status: 400 },
    );
  }

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { classId: true, isPrivate: true, type: true, name: true },
  });

  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  // DM은 enrollment가 아니라 참가자 여부로 접근 결정(GET과 동일 이유). enrollment는 비-DM에서만 조회되며
  // 이후 브로드캐스트 페이로드의 userRole(enrollment?.role)에 재사용된다 — DM이면 null.
  const enrollment = channel.type === 'DM'
    ? null
    : await prisma.enrollment.findUnique({
        where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
      });

  if (channel.type === 'DM') {
    if (!isDmParticipant(channel.name, session.user.id)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a participant' } }, { status: 403 });
    }
  } else {
    if (!enrollment) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
    }
    const allowedPost = await canAccessChannelContent({
      channelId, userId: session.user.id, classId: channel.classId,
      enrollment, userRole: session.user.role,
    });
    if (!allowedPost) {
      return NextResponse.json(
        { error: { code: 'FORBIDDEN', message: 'Not a member of this private channel' } },
        { status: 403 },
      );
    }

    // 공지 채널: 강사·보조강사·매니저·어드민만 게시 가능 (isManagementRole=매니저 전용이라
    // 강사·보조강사가 막히던 버그 → isLectureModerator로 판정).
    if (channel.type === 'ANNOUNCEMENT'
      && !isLectureModerator(enrollment.role)
      && session.user.role !== 'ADMIN'
    ) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: '공지 채널은 강사·보조강사·매니저만 게시할 수 있습니다' } }, { status: 403 });
    }
  }

  const bodyObj = body as Record<string, unknown>;
  const rawAttachments = bodyObj['attachments'] as { fileName: string; fileSize: number; mimeType: string; url: string }[] | undefined;

  // 첨부 size cap — 실제 파일은 /api/v1/upload에서 이미 cap됨; 이건 metadata 보호 cap
  const maxFileSize = await getMaxUploadSizeBytes();
  // 첨부파일 검증 — URL 형식, 파일명 길이, 파일 크기 제한
  const attachmentData = rawAttachments?.map((a) => {
    if (!isAllowedAttachmentUrl(a.url)) return null;
    return {
      fileName: String(a.fileName ?? '').slice(0, 255),
      fileSize: Math.min(Math.max(Number(a.fileSize) || 0, 0), maxFileSize),
      mimeType: String(a.mimeType ?? 'application/octet-stream').slice(0, 127),
      url: a.url,
    };
  }).filter((a): a is NonNullable<typeof a> => a !== null);

  // 멘션 — 소켓 경로(chat-handler)와 동일하게 본문 @@slug(레거시)+id 임베드(신규) 파싱 + 클라 @user id. 본인 제외.
  const { groupSlugs, groupIds: idsFromContent, mentionsEveryone } = parseContentMentions(parsed.data.content);
  const validGroupIds = await resolveMentionedGroupIds(prisma, channel.classId, {
    slugs: groupSlugs,
    ids: [...idsFromContent, ...(parsed.data.mentionedGroupIds ?? [])],
  });
  let mentionedUserIds = Array.from(new Set(parsed.data.mentionedUserIds ?? [])).filter((id) => id !== session.user.id);
  const mentionsData = [
    ...validGroupIds.map((groupId) => ({ type: 'group' as const, groupId })),
    ...mentionedUserIds.map((userId) => ({ type: 'user' as const, userId })),
  ];

  // 답장 — 부모 메시지가 같은 채널·미삭제일 때만 인용 수락. 아니면 일반 메시지로 폴백(에러 X).
  let replyToId: string | null = null;
  let replyParentAuthorId: string | null = null;
  if (parsed.data.replyToId) {
    const parent = await prisma.message.findUnique({
      where: { id: parsed.data.replyToId },
      select: { id: true, channelId: true, deletedAt: true, userId: true },
    });
    if (parent && parent.channelId === channelId && parent.deletedAt == null) {
      replyToId = parent.id;
      replyParentAuthorId = parent.userId;
    }
  }

  const { masked, matches } = scanProfanity(parsed.data.content);

  const message = await prisma.message.create({
    data: {
      channelId,
      userId: session.user.id,
      content: masked,
      mentions: mentionsData.length > 0 ? mentionsData : undefined,
      ...(replyToId ? { replyToId } : {}),
      ...(attachmentData && attachmentData.length > 0 ? {
        attachments: {
          create: attachmentData.map((a) => ({
            fileName: a.fileName,
            fileSize: a.fileSize,
            mimeType: a.mimeType,
            url: a.url,
          })),
        },
      } : {}),
    },
    include: {
      user: { select: { id: true, name: true, globalRole: true, avatarUrl: true } },
      attachments: { select: { id: true, fileName: true, fileSize: true, mimeType: true, url: true } },
      replyTo: { select: replyToSelect },
    },
  });

  if (matches.length > 0) {
    notifyProfanity({
      userId: session.user.id,
      authorName: message.user.name,
      channelName: channel.name,
      classId: channel.classId,
      channelId,
      channelType: channel.type,
      messageId: message.id,
      original: parsed.data.content,
      matches,
    });
  }

  // 멘션 알림 fanout — 소켓 경로와 동일 규칙. 알림 실패해도 메시지는 성공.
  // 브로드캐스트 mentionedUserIds = 그룹+@user 수신자(가시 필터됨). @all은 flag로 전달.
  let groupMentionedIds: string[] = [];
  let userMentionedIds: string[] = [];
  let allMentionedIds: string[] = [];
  const fanoutCtx = {
    messageId: message.id,
    channelId,
    classId: channel.classId,
    isPrivateChannel: channel.isPrivate,
    senderId: session.user.id,
  };
  // LECTURE(강의 채팅, 라이브형)은 멘션 fanout/알림 skip. 그 외 채널은 #238 동작 유지(@all 푸시 커버 위해 allMentionedIds 캡처).
  if (channel.type !== 'LECTURE') {
    // 답장 원작성자를 멘션 수신자로 합집합(자기 답장 제외, 중복은 Set이 흡수) → in-app fanout·네이티브 푸시 둘 다 커버.
    // DM은 제외: 상대는 dmRecipientIds로 이미 푸시되고, DM은 인앱 Notification 행을 쓰지 않음
    // (게다가 크로스클래스 DM은 enrollment 필터에 in-app 행이 걸려 push만 가는 불일치가 생김).
    if (replyParentAuthorId && replyParentAuthorId !== session.user.id && channel.type !== 'DM') {
      mentionedUserIds = Array.from(new Set([...mentionedUserIds, replyParentAuthorId]));
    }
    try {
      [groupMentionedIds, userMentionedIds] = await Promise.all([
        fanoutGroupMentions(fanoutCtx, validGroupIds),
        fanoutUserMentions(fanoutCtx, mentionedUserIds),
      ]);
      if (mentionsEveryone) allMentionedIds = await fanoutAllMentions(fanoutCtx);
    } catch (err) {
      console.error('[messages POST] mention fanout failed:', err);
    }
  }
  const broadcastMentionedUserIds = Array.from(new Set([...groupMentionedIds, ...userMentionedIds]));

  // 네이티브 푸시 — web은 푸시 SDK(FCM/APNS)가 없어 apps/api에 위임(소켓 경로와 동일 dispatchMentionPush).
  // 멘션 없는 메시지도 채널 ALL-구독자 푸시를 위해 항상 위임. fire-and-forget — 실패해도 메시지/응답은 정상.
  // LECTURE(라이브형)은 푸시도 skip.
  if (channel.type !== 'LECTURE') {
    const dmRecipientIds = channel.type === 'DM'
      ? [parseDmOtherUserId(channel.name, session.user.id)].filter((id): id is string => id !== null)
      : [];
    const mentionRecipientIds = Array.from(
      new Set([...groupMentionedIds, ...userMentionedIds, ...allMentionedIds, ...dmRecipientIds]),
    );
    void emitMentionPush({
      channelId,
      senderId: session.user.id,
      senderName: message.user.name,
      content: message.content,
      classId: channel.classId,
      isDirectMessage: channel.type === 'DM',
      mentionRecipientIds,
    }).catch((err) => console.error('[messages POST] push delegate failed:', err));
  }

  // 다른 사용자에게 실시간 broadcast (REST 경로 = 첨부파일 메시지가 주 케이스)
  // 본인은 REST 응답으로 직접 메시지를 받으므로 본인 제외 위해 socket-handler 본인 emit 제외 패턴과 일관되게
  // user:{senderId} room을 제외하고 channel:{channelId} room에 발행 (수신자 측에서 자기 메시지면 무시).
  // 단순화: 모든 channel 멤버에게 발행하고 클라가 자기 id면 dedupe (이미 messages.some(m => m.id === msg.id) 체크 있음).
  try {
    const emitter = await getEmitter();
    emitter.to(`channel:${channelId}`).emit('chat:message:received', {
      id: message.id,
      channelId: message.channelId,
      userId: message.user.id,
      userName: message.user.name,
      userAvatarUrl: message.user.avatarUrl,
      userRole: enrollment?.role ?? null,
      content: message.content,
      createdAt: message.createdAt.toISOString(),
      attachments: message.attachments,
      replyTo: toReplyToDto(message.replyTo),
      mentionedUserIds: broadcastMentionedUserIds,
      mentionsEveryone,
      isDirectMessage: channel.type === 'DM',
    });
  } catch (err) {
    console.error('[messages POST] socket broadcast failed:', err);
    // broadcast 실패해도 REST 응답은 정상 — 다른 사용자는 새로고침 시 보임
  }

  return NextResponse.json({
    data: {
      id: message.id,
      channelId: message.channelId,
      userId: message.user.id,
      userName: message.user.name,
      userAvatarUrl: message.user.avatarUrl,
      userRole: enrollment?.role ?? null,
      isBot: message.user.globalRole === 'BOT',
      content: message.content,
      createdAt: message.createdAt.toISOString(),
      updatedAt: message.updatedAt.toISOString(),
      replyCount: 0,
      attachments: message.attachments,
      reactions: [],
      replyTo: toReplyToDto(message.replyTo),
    },
  }, { status: 201 });
});

// 강의 채팅 일괄 삭제 — 매니저/글로벌 ADMIN이 LECTURE 채널의 모든 메시지를 한 번에 소프트삭제.
// 단일 메시지 삭제(messages/[messageId] DELETE)와 동일하게 deletedAt만 찍고,
// 접속 중인 클라이언트가 즉시 비우도록 channel 룸에 cleared 이벤트를 broadcast한다.
export const DELETE = withErrorHandler(async (_req: NextRequest, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId } = await params;

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { id: true, type: true, classId: true },
  });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  // 일괄 삭제는 강의 채팅 전용 기능 — 일반 채널 메시지를 통째로 지우는 경로를 노출하지 않는다.
  if (channel.type !== 'LECTURE') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Lecture channel only' } }, { status: 403 });
  }

  // 권한: 글로벌 ADMIN 또는 해당 클래스 매니저만(강사·보조강사 제외).
  let isPrivileged = session.user.role === 'ADMIN';
  if (!isPrivileged) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    });
    if (isManagementRole(enrollment?.role)) isPrivileged = true;
  }
  if (!isPrivileged) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not authorized' } }, { status: 403 });
  }

  const { count } = await prisma.message.updateMany({
    where: { channelId, deletedAt: null },
    data: { deletedAt: new Date() },
  });

  // 접속 중인 다른 클라이언트가 즉시 목록을 비우도록 broadcast(이미 빈 채널이면 생략).
  // 삭제를 실행한 매니저 본인 화면은 클라가 로컬 이벤트로 직접 반영하므로 broadcast에 의존하지 않는다.
  if (count > 0) {
    try {
      const emitter = await getEmitter();
      emitter.to(`channel:${channelId}`).emit('chat:channel:messages:cleared', { channelId });
    } catch (err) {
      console.error('[messages DELETE all] socket broadcast failed:', err);
      // broadcast 실패해도 삭제는 완료 — 다른 클라이언트는 새로고침 시 반영
    }
  }

  return NextResponse.json({ data: { count } });
});
