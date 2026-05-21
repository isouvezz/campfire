import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { MANAGEMENT_ROLES } from '@campfire/shared';

interface SearchResultRow {
  id: string;
  channel_id: string;
  user_id: string;
  content: string;
  created_at: Date;
  user_name: string;
  channel_name: string;
}

/** 사용자가 접근 가능한 채널 ID 목록 조회 */
async function getAccessibleChannelIds(userId: string, isAdmin: boolean): Promise<string[]> {
  if (isAdmin) {
    const channels = await prisma.channel.findMany({ select: { id: true } });
    return channels.map((c) => c.id);
  }
  const channels = await prisma.channel.findMany({
    where: {
      OR: [
        { isPrivate: false, class: { enrollments: { some: { userId } } } },
        {
          isPrivate: true,
          OR: [
            { members: { some: { userId } } },
            { class: { enrollments: { some: { userId, role: { in: [...MANAGEMENT_ROLES] } } } } },
          ],
        },
        // DM channel name = 'dm:userIdA:userIdB' (sorted). substring contains는 우연 매칭
        // false-positive 가능 → startsWith/endsWith로 정확 매칭.
        { type: 'DM', OR: [
          { name: { startsWith: `dm:${userId}:` } },
          { name: { endsWith: `:${userId}` } },
        ] },
      ],
    },
    select: { id: true },
  });
  return channels.map((c) => c.id);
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
  const userId = req.nextUrl.searchParams.get('userId');
  // ISO-8601 또는 YYYY-MM-DD 둘 다 받음 — Date 생성자가 두 형태 모두 파싱.
  const fromParam = req.nextUrl.searchParams.get('from');
  const toParam = req.nextUrl.searchParams.get('to');
  // 'true' 만 truthy로 인정 (빈 문자열·다른 값은 미적용).
  const hasAttachments = req.nextUrl.searchParams.get('hasAttachments') === 'true';
  const limit = Math.min(parseInt(req.nextUrl.searchParams.get('limit') ?? '20', 10) || 20, 50);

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
    return NextResponse.json({ data: [] });
  }

  const tsQuery = buildTsQuery(q);

  let data: { id: string; channelId: string; channelName: string; userId: string; userName: string; content: string; createdAt: string }[];

  // 추가 필터 SQL 조각 — FTS와 ILIKE 두 분기에서 공통 사용.
  const fromFilter = validFrom ? Prisma.sql`AND m.created_at >= ${validFrom}` : Prisma.empty;
  const toFilter = validTo ? Prisma.sql`AND m.created_at <= ${validTo}` : Prisma.empty;
  // hasAttachments=true는 attachments 테이블에 row가 있는 메시지만 — EXISTS 서브쿼리.
  const attachmentFilter = hasAttachments
    ? Prisma.sql`AND EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id)`
    : Prisma.empty;

  if (tsQuery) {
    try {
      // PostgreSQL FTS 쿼리
      const rows = await prisma.$queryRaw<SearchResultRow[]>`
        SELECT m.id, m.channel_id, m.user_id, m.content, m.created_at,
               u.name AS user_name, c.name AS channel_name
        FROM messages m
        JOIN users u ON u.id = m.user_id
        JOIN channels c ON c.id = m.channel_id
        WHERE m.deleted_at IS NULL
          AND m.channel_id = ANY(${accessibleChannelIds})
          ${channelId ? Prisma.sql`AND m.channel_id = ${channelId}` : Prisma.empty}
          ${userId ? Prisma.sql`AND m.user_id = ${userId}` : Prisma.empty}
          ${fromFilter}
          ${toFilter}
          ${attachmentFilter}
          AND to_tsvector('simple', m.content) @@ to_tsquery('simple', ${tsQuery})
        ORDER BY m.created_at DESC
        LIMIT ${limit}
      `;

      data = rows.map((r) => ({
        id: r.id,
        channelId: r.channel_id,
        channelName: r.channel_name,
        userId: r.user_id,
        userName: r.user_name,
        content: r.content,
        createdAt: r.created_at.toISOString(),
      }));
    } catch {
      // FTS 실패 시 ILIKE 폴백
      data = await searchWithLike(q, accessibleChannelIds, channelId, userId, validFrom, validTo, hasAttachments, limit);
    }
  } else {
    data = await searchWithLike(q, accessibleChannelIds, channelId, userId, validFrom, validTo, hasAttachments, limit);
  }

  return NextResponse.json({ data });
});

/** ILIKE 폴백 검색 */
async function searchWithLike(
  q: string,
  channelIds: string[],
  channelId: string | null,
  userId: string | null,
  fromDate: Date | null,
  toDate: Date | null,
  hasAttachments: boolean,
  limit: number,
) {
  const fromFilter = fromDate ? Prisma.sql`AND m.created_at >= ${fromDate}` : Prisma.empty;
  const toFilter = toDate ? Prisma.sql`AND m.created_at <= ${toDate}` : Prisma.empty;
  const attachmentFilter = hasAttachments
    ? Prisma.sql`AND EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id)`
    : Prisma.empty;

  const rows = await prisma.$queryRaw<SearchResultRow[]>`
    SELECT m.id, m.channel_id, m.user_id, m.content, m.created_at,
           u.name AS user_name, c.name AS channel_name
    FROM messages m
    JOIN users u ON u.id = m.user_id
    JOIN channels c ON c.id = m.channel_id
    WHERE m.deleted_at IS NULL
      AND m.channel_id = ANY(${channelIds})
      ${channelId ? Prisma.sql`AND m.channel_id = ${channelId}` : Prisma.empty}
      ${userId ? Prisma.sql`AND m.user_id = ${userId}` : Prisma.empty}
      ${fromFilter}
      ${toFilter}
      ${attachmentFilter}
      AND m.content ILIKE ${'%' + q + '%'}
    ORDER BY m.created_at DESC
    LIMIT ${limit}
  `;

  return rows.map((r) => ({
    id: r.id,
    channelId: r.channel_id,
    channelName: r.channel_name,
    userId: r.user_id,
    userName: r.user_name,
    content: r.content,
    createdAt: r.created_at.toISOString(),
  }));
}
