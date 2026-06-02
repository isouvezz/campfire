import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';
import { deleteEmojiObject } from '../_storage';

export const DELETE = withErrorHandler(async (
  _req: Request,
  { params }: { params: Promise<{ classId: string; emojiId: string }> },
) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId, emojiId } = await params;

  const emoji = await prisma.customEmoji.findUnique({
    where: { id: emojiId },
    select: { id: true, classId: true, createdById: true, imageUrl: true },
  });
  if (!emoji || emoji.classId !== classId) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: '이모지를 찾을 수 없습니다' } }, { status: 404 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { role: true },
  });

  const isOwner = emoji.createdById === session.user.id;
  const isManager = isManagementRole(enrollment?.role);
  const isAdmin = session.user.role === 'ADMIN';

  if (!isOwner && !isManager && !isAdmin) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '삭제 권한이 없습니다' } }, { status: 403 });
  }

  await prisma.customEmoji.delete({ where: { id: emojiId } });
  // DB 행 삭제 후 스토리지 객체도 정리(best-effort) — 누수 방지.
  await deleteEmojiObject(emoji.imageUrl);

  return NextResponse.json({ data: { ok: true } });
});
