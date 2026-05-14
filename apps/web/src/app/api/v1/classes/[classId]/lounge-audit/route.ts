import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { canUseLoungePowerTools } from '@campfire/shared';

const ALLOWED_ACTIONS = new Set([
  'LOUNGE_MEGAPHONE_ON',
  'LOUNGE_MEGAPHONE_OFF',
  'LOUNGE_AREA_LISTEN_START',
  'LOUNGE_AREA_LISTEN_END',
  // 클릭 walk 로 전환 (2026-05-13). TELEPORT_* 이름은 backward-compat 유지.
  'LOUNGE_WALK_SELF',
  'LOUNGE_WALK_TO_USER',
  'LOUNGE_TELEPORT_SELF',
  'LOUNGE_TELEPORT_TO_USER',
]);

type Params = { params: Promise<{ classId: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } },
      { status: 401 },
    );
  }

  const { classId } = await params;
  const userId = session.user.id as string;
  const isAdmin = (session.user as { id: string; role?: string }).role === 'ADMIN';

  // 권한 검증: admin이 아니면 enrollment role 확인
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId, classId } },
    });
    if (!enrollment) {
      return NextResponse.json(
        { error: { code: 'FORBIDDEN', message: '수강 중인 클래스가 아닙니다' } },
        { status: 403 },
      );
    }
    if (!canUseLoungePowerTools(enrollment.role)) {
      return NextResponse.json(
        { error: { code: 'FORBIDDEN', message: '권한이 없습니다' } },
        { status: 403 },
      );
    }
  }

  const body = (await req.json().catch(() => ({}))) as {
    action?: unknown;
    metadata?: unknown;
  };

  if (typeof body.action !== 'string' || !ALLOWED_ACTIONS.has(body.action)) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: '유효하지 않은 action입니다' } },
      { status: 400 },
    );
  }

  const action = body.action;
  const metadata =
    body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata)
      ? (body.metadata as Record<string, unknown>)
      : undefined;

  await logAudit({
    userId,
    action,
    target: classId,
    details: { classId, ...metadata },
  });

  return NextResponse.json({ data: { ok: true } });
}
