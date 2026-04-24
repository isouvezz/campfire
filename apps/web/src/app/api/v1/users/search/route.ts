import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const q = req.nextUrl.searchParams.get('q') ?? '';
  const classId = req.nextUrl.searchParams.get('classId');

  if (!classId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'classId required' } }, { status: 400 });
  }

  // 같은 클래스의 유저만 검색
  const enrollments = await prisma.enrollment.findMany({
    where: {
      classId,
      user: q ? { name: { contains: q, mode: 'insensitive' } } : undefined,
    },
    include: { user: { select: { id: true, name: true, avatarUrl: true } } },
    take: 10,
  });

  const data = enrollments.map((e) => ({
    id: e.user.id,
    name: e.user.name,
    avatarUrl: e.user.avatarUrl,
    role: e.role,
  }));

  return NextResponse.json({ data });
});
