import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import type { CaptureScheduleRule, CaptureExclusion } from '@campfire/shared';

export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });
  if (!enrollment && session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  const cls = await prisma.class.findUnique({ where: { id: classId } });
  if (!cls) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Class not found' } }, { status: 404 });
  }

  return NextResponse.json({
    data: {
      id: cls.id,
      name: cls.name,
      description: cls.description,
      isArchived: cls.isArchived,
      brandingMode: cls.brandingMode,
      brandingText: cls.brandingText,
      brandingImage: cls.brandingImage,
      homepageUrl: cls.homepageUrl,
      loungeMapPreset: cls.loungeMapPreset,
      loungeMapCustom: cls.loungeMapCustom ?? null,
      cameraCaptureEnabled: cls.cameraCaptureEnabled,
      cameraCaptureSchedule: (cls.cameraCaptureSchedule ?? []) as unknown as CaptureScheduleRule[],
      cameraCaptureExcludeHolidays: cls.cameraCaptureExcludeHolidays,
      cameraCaptureManualHolidays: (cls.cameraCaptureManualHolidays ?? []) as unknown as CaptureExclusion[],
      recordingSchedule: (cls.recordingSchedule ?? []) as unknown as CaptureScheduleRule[],
      createdAt: cls.createdAt.toISOString(),
      updatedAt: cls.updatedAt.toISOString(),
    },
  });
});
