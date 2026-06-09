import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { getAccessibleChannelIds } from '@/lib/permissions/accessible-channels';
import { dmPartnerId } from '@/features/chat/components/_lib';

interface SearchResultRow {
  id: string;
  channel_id: string;
  user_id: string;
  content: string;
  created_at: Date;
  user_name: string;
  user_avatar: string | null;
  channel_name: string;
  channel_type: string;
  class_id: string;
  thread_id: string | null;
}

/** 검색어를 tsquery 문자열로 변환 (접두사 매칭) */
function buildTsQuery(q: string): string | null {
  const words = q
    .trim()
    .replace(/[^\w\sㄱ-ㅎㅏ-ㅣ가-힣]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return null;
  return words.map((w) => `${w}:*`).join(' & ');
}

export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const q = req.nextUrl.searchParams.get('q') ?? '';
  const channelId = req.nextUrl.searchParams.get('channelId');
  // 클래스 스코프 — 지정 시 해당 클래스의 채널 메시지만 (단 본인 DM은 클래스 무관 항상 포함).
  // 미지정(글로벌 뷰)이면 권한 채널 전체.
  const classId = req.nextUrl.searchParams.get('classId');
  const userId = req.nextUrl.searchParams.get('userId');
  // ISO-8601 또는 YYYY-MM-DD 둘 다 받음 — Date 생성자가 두 형태 모두 파싱.
  const fromParam = req.nextUrl.searchParams.get('from');
  const toParam = req.nextUrl.searchParams.get('to');
  // 'true' 만 truthy로 인정 (빈 문자열·다른 값은 미적용).
  const hasAttachments = req.nextUrl.searchParams.get('hasAttachments') === 'true';
  const limit = Math.min(parseInt(req.nextUrl.searchParams.get('limit') ?? '20', 10) || 20, 50);
  const offset = Math.max(parseInt(req.nextUrl.searchParams.get('offset') ?? '0', 10) || 0, 0);

  // 날짜 필터 검증 — invalid date면 무시.
  const fromDate = fromParam ? new Date(fromParam) : null;
  const toDate = toParam ? new Date(toParam) : null;
  const validFrom = fromDate && !Number.isNaN(fromDate.getTime()) ? fromDate : null;
  const validTo = toDate && !Number.isNaN(toDate.getTime()) ? toDate : null;

  if (!q || q.length < 2) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Query must be at least 2 characters' } }, { status: 400 });
  }

  const isAdmin = session.user.role === 'ADMIN';
  const accessibleChannelIds = await getAccessibleChannelIds(session.user.id, isAdmin);

  if (accessibleChannelIds.length === 0) {
    return NextResponse.json({ data: [], hasMore: false });
  }

  const tsQuery = buildTsQuery(q);

  let rawData: { id: string; channelId: string; channelName: string; userId: string; userName: string; userAvatar: string | null; channelType: string; classId: string; content: string; createdAt: string; threadId: string | null }[];

  // 추가 필터 SQL 조각 — FTS와 ILIKE 두 분기에서 공통 사용.
  const fromFilter = validFrom ? Prisma.sql`AND m.created_at >= ${validFrom}` : Prisma.empty;
  const toFilter = validTo ? Prisma.sql`AND m.created_at <= ${validTo}` : Prisma.empty;
  // 클래스 스코프: 비-DM 채널은 현재 클래스만, DM은 클래스 무관 항상 포함(권한 필터가 이미 본인 DM만 허용).
  const classFilter = classId
    ? Prisma.sql`AND (c.type = 'DM' OR c.class_id = ${classId})`
    : Prisma.empty;
  // hasAttachments=true는 attachments 테이블에 row가 있는 메시지만 — EXISTS 서브쿼리.
  const attachmentFilter = hasAttachments
    ? Prisma.sql`AND EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id)`
    : Prisma.empty;

  if (tsQuery) {
    try {
      // PostgreSQL FTS 쿼리
      const rows = await prisma.$queryRaw<SearchResultRow[]>`
        SELECT m.id, m.channel_id, m.user_id, m.content, m.created_at, m.thread_id,
               u.name AS user_name, u.avatar_url AS user_avatar,
               c.name AS channel_name, c.type AS channel_type, c.class_id AS class_id
        FROM messages m
        JOIN users u ON u.id = m.user_id
        JOIN channels c ON c.id = m.channel_id
        WHERE m.deleted_at IS NULL
          AND m.channel_id = ANY(${accessibleChannelIds})
          ${classFilter}
          ${channelId ? Prisma.sql`AND m.channel_id = ${channelId}` : Prisma.empty}
          ${userId ? Prisma.sql`AND m.user_id = ${userId}` : Prisma.empty}
          ${fromFilter}
          ${toFilter}
          ${attachmentFilter}
          AND (
            to_tsvector('simple', m.content) @@ to_tsquery('simple', ${tsQuery})
            OR to_tsvector('simple', u.name) @@ to_tsquery('simple', ${tsQuery})
          )
        ORDER BY m.created_at DESC
        LIMIT ${limit + 1} OFFSET ${offset}
      `;

      rawData = rows.map((r) => ({
        id: r.id,
        channelId: r.channel_id,
        channelName: r.channel_name,
        userId: r.user_id,
        userName: r.user_name,
        userAvatar: r.user_avatar,
        channelType: r.channel_type,
        classId: r.class_id,
        content: r.content,
        createdAt: r.created_at.toISOString(),
        threadId: r.thread_id,
      }));
    } catch {
      // FTS 실패 시 ILIKE 폴백
      rawData = await searchWithLike(q, accessibleChannelIds, channelId, classId, userId, validFrom, validTo, hasAttachments, limit, offset);
    }
  } else {
    rawData = await searchWithLike(q, accessibleChannelIds, channelId, classId, userId, validFrom, validTo, hasAttachments, limit, offset);
  }

  const hasMore = rawData.length > limit;
  const data = rawData.slice(0, limit);

  // DM 결과는 채널명(dm:a:b) 대신 상대방 이름으로 표시.
  // dmRows는 data와 동일 객체 참조 — d.channelName 변형이 data에 그대로 반영됨(data를 copy로 바꾸지 말 것).
  const selfId = session.user.id;
  const dmRows = data.filter((d) => d.channelType === 'DM');
  if (dmRows.length > 0) {
    const partnerIds = [...new Set(
      dmRows.map((d) => dmPartnerId(d.channelName, selfId)).filter((x): x is string => x !== null),
    )];
    const partners = partnerIds.length > 0
      ? await prisma.user.findMany({ where: { id: { in: partnerIds } }, select: { id: true, name: true } })
      : [];
    const nameById = new Map(partners.map((p) => [p.id, p.name]));
    for (const d of dmRows) {
      const pid = dmPartnerId(d.channelName, selfId);
      d.channelName = pid ? (nameById.get(pid) ?? 'DM') : 'DM';
    }
  }

  return NextResponse.json({ data, hasMore });
});

/** ILIKE 폴백 검색 */
async function searchWithLike(
  q: string,
  channelIds: string[],
  channelId: string | null,
  classId: string | null,
  userId: string | null,
  fromDate: Date | null,
  toDate: Date | null,
  hasAttachments: boolean,
  limit: number,
  offset: number,
) {
  const fromFilter = fromDate ? Prisma.sql`AND m.created_at >= ${fromDate}` : Prisma.empty;
  const toFilter = toDate ? Prisma.sql`AND m.created_at <= ${toDate}` : Prisma.empty;
  const classFilter = classId
    ? Prisma.sql`AND (c.type = 'DM' OR c.class_id = ${classId})`
    : Prisma.empty;
  const attachmentFilter = hasAttachments
    ? Prisma.sql`AND EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id)`
    : Prisma.empty;

  const rows = await prisma.$queryRaw<SearchResultRow[]>`
    SELECT m.id, m.channel_id, m.user_id, m.content, m.created_at, m.thread_id,
           u.name AS user_name, u.avatar_url AS user_avatar,
           c.name AS channel_name, c.type AS channel_type, c.class_id AS class_id
    FROM messages m
    JOIN users u ON u.id = m.user_id
    JOIN channels c ON c.id = m.channel_id
    WHERE m.deleted_at IS NULL
      AND m.channel_id = ANY(${channelIds})
      ${classFilter}
      ${channelId ? Prisma.sql`AND m.channel_id = ${channelId}` : Prisma.empty}
      ${userId ? Prisma.sql`AND m.user_id = ${userId}` : Prisma.empty}
      ${fromFilter}
      ${toFilter}
      ${attachmentFilter}
      AND (m.content ILIKE ${'%' + q + '%'} OR u.name ILIKE ${'%' + q + '%'})
    ORDER BY m.created_at DESC
    LIMIT ${limit + 1} OFFSET ${offset}
  `;

  return rows.map((r) => ({
    id: r.id,
    channelId: r.channel_id,
    channelName: r.channel_name,
    userId: r.user_id,
    userName: r.user_name,
    userAvatar: r.user_avatar,
    channelType: r.channel_type,
    classId: r.class_id,
    content: r.content,
    createdAt: r.created_at.toISOString(),
    threadId: r.thread_id,
  }));
}
