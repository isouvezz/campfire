import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { randomUUID } from 'crypto';
import { hash } from 'bcryptjs';
import cronParser from 'cron-parser';
import { withErrorHandler } from '@/lib/api-error';
import { notifyScheduler } from '@/lib/scheduler-sync';
import { isManagementRole, AUTO_MESSAGE_MAX_PER_CLASS, AUTO_MESSAGE_MAX_CONTENT_LENGTH } from '@campfire/shared';

type Ctx = { params: Promise<{ classId: string }> };

export const GET = withErrorHandler(async (_req: Request, { params }: Ctx) => {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const { classId } = await params;
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId } } });
    if (!enrollment) return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  const rows = await prisma.autoMessage.findMany({
    where: { classId },
    include: { channel: { select: { name: true } } },
    orderBy: { createdAt: 'asc' },
  });

  return NextResponse.json({
    data: rows.map((r) => ({
      id: r.id,
      classId: r.classId,
      channelId: r.channelId,
      channelName: r.channel.name,
      cron: r.cron,
      content: r.content,
      enabled: r.enabled,
      nextRunAt: r.nextRunAt?.toISOString() ?? null,
      lastRunAt: r.lastRunAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    })),
  });
});

export const POST = withErrorHandler(async (req: Request, { params }: Ctx) => {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const { classId } = await params;
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId } } });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }

  const cls = await prisma.class.findUnique({ where: { id: classId } });
  if (!cls) return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Class not found' } }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const channelId = typeof body.channelId === 'string' ? body.channelId : '';
  const cron = typeof body.cron === 'string' ? body.cron : '';
  const content = typeof body.content === 'string' ? body.content : '';
  const enabled = typeof body.enabled === 'boolean' ? body.enabled : true;

  if (!channelId || !cron || !content) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'channelId, cron, content required' } }, { status: 400 });
  }

  if (content.length < 1 || content.length > AUTO_MESSAGE_MAX_CONTENT_LENGTH) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: `content는 1-${AUTO_MESSAGE_MAX_CONTENT_LENGTH}자` } }, { status: 400 });
  }

  let nextRunAt: Date;
  try {
    nextRunAt = cronParser.parseExpression(cron, { tz: 'Asia/Seoul' }).next().toDate();
  } catch {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '잘못된 cron 식' } }, { status: 400 });
  }

  const channel = await prisma.channel.findUnique({ where: { id: channelId } });
  if (!channel || channel.classId !== classId) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '같은 클래스의 채널만 가능' } }, { status: 400 });
  }
  if (channel.type !== 'TEXT' && channel.type !== 'ANNOUNCEMENT') {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'TEXT/ANNOUNCEMENT 채널만 가능' } }, { status: 400 });
  }
  if (channel.isPrivate) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '비공개 채널은 지원하지 않습니다' } }, { status: 400 });
  }

  const count = await prisma.autoMessage.count({ where: { classId } });
  if (count >= AUTO_MESSAGE_MAX_PER_CLASS) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: `자동 메시지는 최대 ${AUTO_MESSAGE_MAX_PER_CLASS}개` } }, { status: 400 });
  }

  let bot = await prisma.classBot.findUnique({ where: { classId } });
  if (!bot) {
    const passwordHash = await hash(randomUUID(), 12);
    bot = await prisma.$transaction(async (tx) => {
      const botUser = await tx.user.create({
        data: {
          email: `class-bot-${classId}@campfire.internal`,
          name: `${cls.name} 봇`,
          passwordHash,
          globalRole: 'BOT',
          apiKey: randomUUID(),
        },
      });
      return tx.classBot.create({ data: { classId, userId: botUser.id } });
    });
  }

  const created = await prisma.autoMessage.create({
    data: {
      classId,
      channelId,
      cron,
      content,
      enabled,
      nextRunAt,
      createdBy: session.user.id,
    },
    include: { channel: { select: { name: true } } },
  });

  await notifyScheduler(created.id);

  return NextResponse.json({
    data: {
      autoMessage: {
        id: created.id,
        classId: created.classId,
        channelId: created.channelId,
        channelName: created.channel.name,
        cron: created.cron,
        content: created.content,
        enabled: created.enabled,
        nextRunAt: created.nextRunAt?.toISOString() ?? null,
        lastRunAt: null,
        createdAt: created.createdAt.toISOString(),
      },
    },
  }, { status: 201 });
});
