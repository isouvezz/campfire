import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const url = new URL(req.url);
  const classIdFilter = url.searchParams.get('classId') ?? undefined;
  const onlyBypassOff = url.searchParams.get('onlyBypassOff') === 'true';

  const channels = await prisma.channel.findMany({
    where: {
      isPrivate: true,
      ...(classIdFilter && { classId: classIdFilter }),
      ...(onlyBypassOff && { allowManagerBypass: false }),
    },
    include: {
      class: { select: { id: true, name: true } },
      _count: { select: { members: true, channelGroups: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });

  return NextResponse.json({
    data: channels.map((c) => ({
      id: c.id,
      name: c.name,
      classId: c.classId,
      className: c.class.name,
      allowManagerBypass: c.allowManagerBypass,
      memberCount: c._count.members,
      groupCount: c._count.channelGroups,
      createdAt: c.createdAt,
    })),
  });
});
