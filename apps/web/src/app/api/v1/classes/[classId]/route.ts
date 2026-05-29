import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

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
      createdAt: cls.createdAt.toISOString(),
      updatedAt: cls.updatedAt.toISOString(),
    },
  });
});
