import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const logs = await prisma.auditLog.findMany({
    include: { user: { select: { name: true } } },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  const data = logs.map((l) => ({
    id: l.id,
    userName: l.user?.name ?? 'System',
    action: l.action,
    target: l.target,
    details: l.details,
    createdAt: l.createdAt.toISOString(),
  }));

  return NextResponse.json({ data });
});
