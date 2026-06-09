import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canAccessChannelContent } from '@/lib/permissions/channel-access';
import { isDmParticipant } from '@/app/api/v1/dm/_lib';
import { buildClassRoleMap, serializeMessageAuthor } from '@/lib/message-author';
import { replyToSelect, toReplyToDto } from '@/lib/reply-dto';

/**
 * GET /api/v1/channels/:channelId/messages/:messageId/context?limit=25
 * 대상 메시지 전후 N개 메시지를 반환 (검색 결과 스크롤 이동용)
 */
export const GET = withErrorHandler(async (req: NextRequest, { params }: { params: Promise<{ channelId: string; messageId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId, messageId } = await params;
  const limit = Math.min(parseInt(req.nextUrl.searchParams.get('limit') ?? '25', 10) || 25, 50);

  // 채널 접근 권한 확인
  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { classId: true, isPrivate: true, type: true, name: true },
  });

  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  // DM 채널 — 구조적 파싱으로 참가자 확인 (substring includes는 false-positive 위험)
  if (channel.type === 'DM') {
    if (!isDmParticipant(channel.name, session.user.id)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a member of this DM' } }, { status: 403 });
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
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a member of this private channel' } }, { status: 403 });
    }
  }

  // 대상 메시지 조회 — messageId는 전역 고유이므로 반드시 이 채널 소속인지 검증해야 한다.
  // (미검증 시 접근 가능한 아무 채널을 경유해 타 채널/타 클래스 메시지를 읽거나, 그 메시지가
  //  before/after 사이에 끼어 UI에 노출되는 교차 채널 누수 발생.)
  const target = await prisma.message.findUnique({
    where: { id: messageId },
    select: { createdAt: true, channelId: true },
  });

  if (!target || target.channelId !== channelId) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Message not found' } }, { status: 404 });
  }

  const includeRelations = {
    user: { select: { id: true, name: true, globalRole: true, avatarUrl: true } },
    attachments: { select: { id: true, fileName: true, fileSize: true, mimeType: true, url: true } },
    reactions: { select: { emoji: true, userId: true, user: { select: { name: true } } }, orderBy: { createdAt: 'asc' } },
    _count: { select: { replies: { where: { deletedAt: null } } } },
    replyTo: { select: replyToSelect },
  } as const;

  // 대상 이전 메시지 (오래된 순)
  const [before, after] = await Promise.all([
    prisma.message.findMany({
      where: { channelId, deletedAt: null, threadId: null, createdAt: { lt: target.createdAt } },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: includeRelations,
    }),
    prisma.message.findMany({
      where: { channelId, deletedAt: null, threadId: null, createdAt: { gt: target.createdAt } },
      orderBy: { createdAt: 'asc' },
      take: limit,
      include: includeRelations,
    }),
  ]);

  // 대상 메시지 자체
  const targetMsg = await prisma.message.findUnique({
    where: { id: messageId },
    include: includeRelations,
  });

  if (!targetMsg) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Message not found' } }, { status: 404 });
  }

  // 시간순 정렬: before(역순) + target + after
  const all = [...before.reverse(), targetMsg, ...after];

  // 작성자 클래스 역할 배치 조회 — 일반 목록 라우트와 동일하게 userRole 포함(검색·permalink 입장 시
  // 권한 사용자 이름색·뱃지 정상화). 단일 출처 serializeMessageAuthor 경유.
  const roleMap = await buildClassRoleMap(channel.classId, [...new Set(all.map((m) => m.user.id))]);

  // 스레드 요약 배치: 로드된 메시지의 답글 참여자(최대 3, 중복 제거)·마지막 답글 시각
  const parentIds = all.map((m) => m.id);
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

  const data = all.map((m) => {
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
      replyTo: toReplyToDto(m.replyTo),
      attachments: m.attachments,
      reactions,
      threadLastReplyAt: threadSummary.get(m.id)?.lastReplyAt ?? null,
      threadParticipants: threadSummary.get(m.id)?.participants ?? [],
      pinnedAt: m.pinnedAt ? m.pinnedAt.toISOString() : null,
    };
  });

  const targetIndex = data.findIndex((m) => m.id === messageId);

  return NextResponse.json({
    data,
    meta: {
      targetIndex,
      hasMoreBefore: before.length >= limit,
      hasMoreAfter: after.length >= limit,
    },
  });
});
