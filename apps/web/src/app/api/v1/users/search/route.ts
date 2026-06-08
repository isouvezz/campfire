import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canViewClass } from '@/lib/group-permissions';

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

  // 클래스 가시 권한 — groups/suggestions와 동일 helper로 일관성 유지.
  if (!(await canViewClass(session.user.id, session.user.role, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } }, { status: 403 });
  }

  // 같은 클래스의 유저만 조회. 빈 q면 전체 — 채널 멤버 선택 모달 등에서 직접 리스트 노출용.
  const enrollments = await prisma.enrollment.findMany({
    where: {
      classId,
      // 탈퇴(비활성) 사용자는 멘션/멤버 선택 후보에서 숨김
      user: { isActive: true, ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}) },
    },
    include: { user: { select: { id: true, name: true, email: true, avatarUrl: true } } },
    take: 100,
    orderBy: { user: { name: 'asc' } },
  });

  // 동명이인 disambiguation — 같은 이름이 2명 이상이면 멘션 popup에서 email 일부 노출.
  // 이름만 같으면 mention 클릭 시 첫 매치를 사용하므로 (의도와 다른 사용자에게 알림 가능).
  // email은 "user@likelion.org" → "user@..." 형태로 prefix만 노출 (privacy).
  const nameCount = new Map<string, number>();
  for (const e of enrollments) {
    nameCount.set(e.user.name, (nameCount.get(e.user.name) ?? 0) + 1);
  }

  const data = enrollments.map((e) => {
    const isAmbiguous = (nameCount.get(e.user.name) ?? 0) > 1;
    return {
      id: e.user.id,
      name: e.user.name,
      avatarUrl: e.user.avatarUrl,
      role: e.role,
      // ambiguous한 경우만 emailPrefix 제공 — UI는 이를 받으면 보조 텍스트로 노출.
      ...(isAmbiguous ? { emailPrefix: e.user.email.split('@')[0] } : {}),
    };
  });

  return NextResponse.json({ data });
});
