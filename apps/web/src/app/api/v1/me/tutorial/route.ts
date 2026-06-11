import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

// 튜토리얼 "봤음" 플래그 — 첫 로그인 자동시작 1회 판정 + 재생 버튼은 무관.
export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const u = await prisma.user.findUnique({ where: { id: session.user.id }, select: { tutorialSeenAt: true } });
  return NextResponse.json({ data: { seen: u?.tutorialSeenAt != null } });
});

// 멱등 — 이미 값이 있으면 no-op.
export const PATCH = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const u = await prisma.user.findUnique({ where: { id: session.user.id }, select: { tutorialSeenAt: true } });
  if (u && u.tutorialSeenAt == null) {
    await prisma.user.update({ where: { id: session.user.id }, data: { tutorialSeenAt: new Date() } });
  }
  return NextResponse.json({ data: { ok: true } });
});
