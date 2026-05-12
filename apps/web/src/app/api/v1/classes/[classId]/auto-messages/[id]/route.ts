import { NextResponse } from 'next/server';
import type { Session } from 'next-auth';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import cronParser from 'cron-parser';
import { withErrorHandler } from '@/lib/api-error';
import { notifyScheduler } from '@/lib/scheduler-sync';
import { isManagementRole, AUTO_MESSAGE_MAX_CONTENT_LENGTH } from '@campfire/shared';

type Ctx = { params: Promise<{ classId: string; id: string }> };

async function guard(session: Session | null, classId: string) {
  if (!session?.user) return { error: 'UNAUTHORIZED' as const };
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId } } });
    if (!enrollment || !isManagementRole(enrollment.role)) return { error: 'FORBIDDEN' as const };
  }
  return { ok: true as const };
}

export const PATCH = withErrorHandler(async (req: Request, { params }: Ctx) => {
  const session = await auth();
  const { classId, id } = await params;
  const g = await guard(session, classId);
  if ('error' in g && g.error === 'UNAUTHORIZED') return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  if ('error' in g && g.error === 'FORBIDDEN') return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });

  const existing = await prisma.autoMessage.findUnique({ where: { id } });
  if (!existing || existing.classId !== classId) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: '대상 없음' } }, { status: 404 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    enabled?: unknown;
    cron?: unknown;
    content?: unknown;
    channelId?: unknown;
  };
  const update: {
    enabled?: boolean;
    cron?: string;
    nextRunAt?: Date;
    content?: string;
    channelId?: string;
  } = {};

  if (typeof body.enabled === 'boolean') update.enabled = body.enabled;

  if (typeof body.cron === 'string') {
    try {
      const next = cronParser.parseExpression(body.cron, { tz: 'Asia/Seoul' }).next().toDate();
      update.cron = body.cron;
      update.nextRunAt = next;
    } catch {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '잘못된 cron 식' } }, { status: 400 });
    }
  }

  if (typeof body.content === 'string') {
    if (body.content.length < 1 || body.content.length > AUTO_MESSAGE_MAX_CONTENT_LENGTH) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: `content 1-${AUTO_MESSAGE_MAX_CONTENT_LENGTH}자` } }, { status: 400 });
    }
    update.content = body.content;
  }

  if (typeof body.channelId === 'string') {
    const channel = await prisma.channel.findUnique({ where: { id: body.channelId } });
    if (!channel || channel.classId !== classId) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '같은 클래스 채널만' } }, { status: 400 });
    }
    if (channel.type !== 'TEXT' && channel.type !== 'ANNOUNCEMENT') {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'TEXT/ANNOUNCEMENT만' } }, { status: 400 });
    }
    if (channel.isPrivate) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '비공개 채널 미지원' } }, { status: 400 });
    }
    update.channelId = body.channelId;
  }

  const updated = await prisma.autoMessage.update({
    where: { id },
    data: update,
    include: { channel: { select: { name: true } } },
  });

  await notifyScheduler(updated.id);

  return NextResponse.json({
    data: {
      autoMessage: {
        id: updated.id,
        classId: updated.classId,
        channelId: updated.channelId,
        channelName: updated.channel.name,
        cron: updated.cron,
        content: updated.content,
        enabled: updated.enabled,
        nextRunAt: updated.nextRunAt?.toISOString() ?? null,
        lastRunAt: updated.lastRunAt?.toISOString() ?? null,
        createdAt: updated.createdAt.toISOString(),
      },
    },
  });
});

export const DELETE = withErrorHandler(async (_req: Request, { params }: Ctx) => {
  const session = await auth();
  const { classId, id } = await params;
  const g = await guard(session, classId);
  if ('error' in g && g.error === 'UNAUTHORIZED') return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  if ('error' in g && g.error === 'FORBIDDEN') return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });

  const existing = await prisma.autoMessage.findUnique({ where: { id } });
  if (!existing || existing.classId !== classId) {
    return new NextResponse(null, { status: 204 });
  }
  await prisma.autoMessage.delete({ where: { id } });
  await notifyScheduler(id);
  return new NextResponse(null, { status: 204 });
});
