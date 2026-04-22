import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

function isAdmin(role?: string) { return role === 'ADMIN'; }

export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || !isAdmin(session.user.role)) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const q = req.nextUrl.searchParams.get('q') ?? '';

  const users = await prisma.user.findMany({
    where: q ? { name: { contains: q, mode: 'insensitive' } } : undefined,
    select: { id: true, name: true, email: true, globalRole: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  return NextResponse.json({ data: users });
});
