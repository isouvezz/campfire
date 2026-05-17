import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

type Params = { params: Promise<{ classId: string }> };

/**
 * POST /api/v1/classes/[classId]/lounge-position
 *
 * Phase 4a Task 11: 라운지 좌표 best-effort upsert.
 * - kind=SPAWN: 입장 직후 1회 (clients fire once after first position settle)
 * - kind=SAMPLE: 30s 주기 (clients fire on interval)
 *
 * Composite unique (userId, classId, kind) — SPAWN/SAMPLE은 별개 row로 보존.
 */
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
  const role = (session.user as { id: string; role?: string }).role;
  const isAdmin = role === 'ADMIN';

  const body = (await req.json().catch(() => ({}))) as {
    x?: unknown;
    y?: unknown;
    kind?: unknown;
  };

  const x = typeof body.x === 'number' ? body.x : NaN;
  const y = typeof body.y === 'number' ? body.y : NaN;
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: '유효하지 않은 좌표입니다' } },
      { status: 400 },
    );
  }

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
  }

  const k: 'SPAWN' | 'SAMPLE' = body.kind === 'SPAWN' ? 'SPAWN' : 'SAMPLE';
  const xi = Math.round(x);
  const yi = Math.round(y);

  await prisma.loungePosition.upsert({
    where: { userId_classId_kind: { userId, classId, kind: k } },
    create: { userId, classId, kind: k, x: xi, y: yi },
    update: { x: xi, y: yi, capturedAt: new Date() },
  });

  return NextResponse.json({ ok: true });
}
