import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';
import { validateTipTapContent, isContentNonEmpty } from '@/lib/tiptap-validation';
import { toKSTDate } from '@/lib/kst-date';

export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId } },
    });
    if (!enrollment) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
    }
  }

  const popup = await prisma.dailyPopup.findUnique({ where: { classId } });
  if (!popup) {
    return NextResponse.json({ data: { popup: null, shouldShow: false } });
  }

  const view = await prisma.dailyPopupView.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });
  const todayKST = toKSTDate(new Date());
  const lastSeenKST = view ? toKSTDate(view.lastSeenDate) : null;
  const shouldShow = popup.enabled && isContentNonEmpty(popup.contentJson) && lastSeenKST !== todayKST;

  return NextResponse.json({
    data: {
      popup: {
        id: popup.id,
        classId: popup.classId,
        enabled: popup.enabled,
        contentJson: popup.contentJson,
        updatedBy: popup.updatedBy,
        createdAt: popup.createdAt.toISOString(),
        updatedAt: popup.updatedAt.toISOString(),
      },
      shouldShow,
    },
  });
});

export const PUT = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId } },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }
  const body = await req.json().catch(() => ({}));
  const enabled = typeof body.enabled === 'boolean' ? body.enabled : true;
  const contentJson = body.contentJson;
  if (!contentJson || typeof contentJson !== 'object') {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'contentJson 필요' } }, { status: 400 });
  }
  const v = validateTipTapContent(contentJson, { maxTextLength: 5000, maxImages: 5 });
  if (!v.ok) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: `contentJson 검증 실패: ${v.reason}` } }, { status: 400 });
  }
  const popup = await prisma.dailyPopup.upsert({
    where: { classId },
    update: { enabled, contentJson, updatedBy: session.user.id },
    create: { classId, enabled, contentJson, updatedBy: session.user.id },
  });
  return NextResponse.json({
    data: {
      popup: {
        id: popup.id,
        classId: popup.classId,
        enabled: popup.enabled,
        contentJson: popup.contentJson,
        updatedBy: popup.updatedBy,
        createdAt: popup.createdAt.toISOString(),
        updatedAt: popup.updatedAt.toISOString(),
      },
    },
  });
});
