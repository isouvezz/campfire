import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }
  const kind = req.nextUrl.searchParams.get('kind');

  if (kind === 'CLASSROOM') {
    const rows = await prisma.class.findMany({
      where: { id: { startsWith: 'loadtest-' } },
      orderBy: { id: 'asc' },
      select: { id: true, name: true },
    });
    return NextResponse.json({ targets: rows });
  }
  if (kind === 'VOICE') {
    const rows = await prisma.channel.findMany({
      where: { id: { startsWith: 'voice-loadtest-' }, type: 'VOICE' },
      orderBy: { id: 'asc' },
      select: { id: true, name: true },
    });
    return NextResponse.json({ targets: rows });
  }
  return NextResponse.json({ error: { code: 'INVALID_KIND' } }, { status: 400 });
});
