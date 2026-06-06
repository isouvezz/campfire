import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canViewClass } from '@/lib/group-permissions';

type Ctx = { params: Promise<{ classId: string }> };

/**
 * 그룹 자동완성 — 해당 클래스에 enrolled된 사용자에게만 노출.
 * ?q= 시작 부분 매칭 (slug, name 둘 다). 빈 q면 전체 그룹 — 채널 생성/멤버 모달에서 직접 리스트 노출용.
 */
export const GET = withErrorHandler(async (req: NextRequest, ctx: Ctx) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await ctx.params;
  if (!(await canViewClass(session.user.id, session.user.role, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not authorized' } }, { status: 403 });
  }

  const q = (req.nextUrl.searchParams.get('q') ?? '').trim().toLowerCase();

  const groups = await prisma.group.findMany({
    where: {
      classId,
      ...(q ? { OR: [
        { slug: { startsWith: q } },
        { name: { contains: q, mode: 'insensitive' } },
      ] } : {}),
    },
    select: {
      id: true,
      name: true,
      slug: true,
      _count: { select: { members: true } },
      // 본인 멤버십 — 그룹 멘션(@@slug) 강조에 사용(클라가 @@슬러그→내 멤버십 해석).
      members: { where: { userId: session.user.id }, select: { userId: true }, take: 1 },
    },
    orderBy: { name: 'asc' },
    take: 50,
  });

  return NextResponse.json({
    data: groups.map((g) => ({ id: g.id, name: g.name, slug: g.slug, memberCount: g._count.members, viewerIsMember: g.members.length > 0 })),
  });
});
