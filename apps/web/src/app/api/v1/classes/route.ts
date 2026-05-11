import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const enrollments = await prisma.enrollment.findMany({
    where: { userId: session.user.id },
    include: { class: true },
  });

  const data = enrollments.map((e) => ({
    classId: e.class.id,
    role: e.role,
    className: e.class.name,
    description: e.class.description,
    colorPreset: e.class.colorPreset,
  }));

  return NextResponse.json({ data });
});
