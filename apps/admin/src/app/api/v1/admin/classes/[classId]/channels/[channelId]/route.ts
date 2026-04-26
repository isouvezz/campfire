import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';

type RouteContext = { params: Promise<{ classId: string; channelId: string }> };

export const DELETE = withErrorHandler(async (_req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { classId, channelId } = await ctx.params;

  await prisma.channel.delete({ where: { id: channelId } });

  await logAudit({ userId: session.user.id, action: 'CHANNEL_DELETE', target: classId, details: { channelId } });

  return NextResponse.json({ data: { success: true } });
});
