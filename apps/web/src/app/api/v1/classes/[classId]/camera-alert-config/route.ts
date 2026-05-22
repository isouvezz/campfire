import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

const MANAGEMENT = ['INSTRUCTOR', 'ASSISTANT', 'MANAGER'] as const;

/** 매니저+/ADMIN 게이트. 통과 시 null, 아니면 에러 NextResponse. */
async function requireManager(userId: string, isAdmin: boolean, classId: string) {
  if (isAdmin) return null;
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId, classId } },
    select: { role: true },
  });
  if (!enrollment || !isManagementRole(enrollment.role)) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
  }
  return null;
}

export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const { classId } = await params;
  const gate = await requireManager(session.user.id, session.user.role === 'ADMIN', classId);
  if (gate) return gate;

  const config = await prisma.cameraAlertConfig.findUnique({ where: { classId } });
  return NextResponse.json({
    data: {
      enabled: config?.enabled ?? false,
      recipientUserIds: config?.recipientUserIds ?? [],
    },
  });
});

export const PUT = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const { classId } = await params;
  const gate = await requireManager(session.user.id, session.user.role === 'ADMIN', classId);
  if (gate) return gate;

  const body = (await req.json()) as { enabled?: boolean; recipientUserIds?: string[] };
  const enabled = !!body.enabled;
  const requested = Array.isArray(body.recipientUserIds) ? body.recipientUserIds : [];

  // 수신자는 해당 클래스 매니저+ 만 허용 — 서버 검증.
  const validEnrollments = requested.length > 0
    ? await prisma.enrollment.findMany({
        where: { classId, userId: { in: requested }, role: { in: [...MANAGEMENT] } },
        select: { userId: true },
      })
    : [];
  const recipientUserIds = validEnrollments.map((e) => e.userId);

  const config = await prisma.cameraAlertConfig.upsert({
    where: { classId },
    create: { classId, enabled, recipientUserIds },
    update: { enabled, recipientUserIds },
  });

  return NextResponse.json({
    data: { enabled: config.enabled, recipientUserIds: config.recipientUserIds },
  });
});
