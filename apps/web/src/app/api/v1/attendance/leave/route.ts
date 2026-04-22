import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const POST = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const body = (await req.json()) as { attendanceId?: string };
  if (!body.attendanceId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'attendanceId required' } }, { status: 400 });
  }

  const record = await prisma.attendance.findUnique({ where: { id: body.attendanceId } });
  if (!record || record.userId !== session.user.id) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Record not found' } }, { status: 404 });
  }

  const now = new Date();
  const duration = Math.floor((now.getTime() - record.joinedAt.getTime()) / 1000);

  await prisma.attendance.update({
    where: { id: body.attendanceId },
    data: { leftAt: now, duration },
  });

  return NextResponse.json({ data: { ok: true, duration } });
});
