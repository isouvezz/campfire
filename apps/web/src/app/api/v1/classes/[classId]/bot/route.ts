import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { randomUUID } from 'crypto';
import { hash } from 'bcryptjs';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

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

  const bot = await prisma.classBot.findUnique({
    where: { classId },
    include: { user: { select: { id: true, name: true, avatarUrl: true, apiKey: true } } },
  });
  if (!bot) return NextResponse.json({ data: { bot: null } });

  return NextResponse.json({
    data: {
      bot: {
        userId: bot.user.id,
        name: bot.user.name,
        avatarUrl: bot.user.avatarUrl,
        // 키 값은 보안상 노출하지 않고 발급 여부만 알린다. 값은 재발급 시 1회만 반환.
        hasApiKey: !!bot.user.apiKey,
      },
    },
  });
});

export const PUT = withErrorHandler(async (req: Request, { params }: Ctx) => {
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
  const name: string | undefined = typeof body.name === 'string' ? body.name.trim() : undefined;
  const avatarUrl: string | null | undefined =
    body.avatarUrl === null ? null : typeof body.avatarUrl === 'string' ? body.avatarUrl : undefined;

  if (name !== undefined && (name.length < 1 || name.length > 40)) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '봇 이름은 1-40자' } }, { status: 400 });
  }

  let bot = await prisma.classBot.findUnique({ where: { classId }, include: { user: true } });

  if (!bot) {
    const passwordHash = await hash(randomUUID(), 12);
    bot = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: `class-bot-${classId}@campfire.internal`,
          name: name ?? `${cls.name} 봇`,
          passwordHash,
          globalRole: 'BOT',
          apiKey: randomUUID(),
          avatarUrl: avatarUrl ?? null,
        },
      });
      return tx.classBot.create({
        data: { classId, userId: user.id },
        include: { user: true },
      });
    });
  } else {
    const update: Record<string, unknown> = {};
    if (name !== undefined) update['name'] = name;
    if (avatarUrl !== undefined) update['avatarUrl'] = avatarUrl;
    if (Object.keys(update).length > 0) {
      await prisma.user.update({ where: { id: bot.userId }, data: update });
    }
    bot = await prisma.classBot.findUnique({ where: { classId }, include: { user: true } });
  }

  return NextResponse.json({
    data: {
      bot: {
        userId: bot!.user.id,
        name: bot!.user.name,
        avatarUrl: bot!.user.avatarUrl,
      },
    },
  });
});
