import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isManagementRole } from '@campfire/shared';
import { isValidMapPreset } from '@/features/lounge/lib/lounge-presets';

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ classId: string }> },
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;
  const isAdmin = (session.user as { id: string; role?: string }).role === 'ADMIN';

  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id as string, classId } },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }

  const body = (await req.json().catch(() => ({}))) as { loungeMapPreset?: unknown; clearCustomMap?: unknown };
  const preset = body.loungeMapPreset;
  const clearCustomMap = body.clearCustomMap === true;

  if (typeof preset !== 'string' || !isValidMapPreset(preset)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '유효하지 않은 맵 프리셋' } }, { status: 400 });
  }

  const data: { loungeMapPreset: string; loungeMapCustom?: null } = { loungeMapPreset: preset };
  if (clearCustomMap) data.loungeMapCustom = null;

  const updated = await prisma.class.update({
    where: { id: classId },
    data,
    select: { id: true, loungeMapPreset: true },
  });

  return NextResponse.json({ data: { classId: updated.id, loungeMapPreset: updated.loungeMapPreset } });
}
