import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function GET(_req: Request, { params }: { params: Promise<{ channelId: string }> }) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId } = await params;

  const pins = await prisma.message.findMany({
    where: { channelId, deletedAt: null, pinnedAt: { not: null } },
    orderBy: { pinnedAt: 'desc' },
    include: { user: { select: { id: true, name: true } } },
  });

  const data = pins.map((m) => ({
    id: m.id,
    channelId: m.channelId,
    userId: m.user.id,
    userName: m.user.name,
    content: m.content,
    createdAt: m.createdAt.toISOString(),
    pinnedAt: m.pinnedAt!.toISOString(),
  }));

  return NextResponse.json({ data });
}
