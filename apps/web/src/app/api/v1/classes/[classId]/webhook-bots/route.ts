import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { randomUUID } from 'crypto';
import { hash } from 'bcryptjs';
import { withErrorHandler } from '@/lib/api-error';
import { requireManager } from './_lib';

type Ctx = { params: Promise<{ classId: string }> };

// 연동(웹훅) 봇 목록 — 키 값은 노출하지 않고 발급 여부만.
export const GET = withErrorHandler(async (_req: Request, { params }: Ctx) => {
  const { classId } = await params;
  const denied = await requireManager(classId);
  if (denied) return denied;

  const bots = await prisma.webhookBot.findMany({
    where: { classId },
    include: { user: { select: { id: true, name: true, avatarUrl: true, apiKey: true, isActive: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return NextResponse.json({
    data: {
      bots: bots.map((b) => ({
        id: b.id,
        userId: b.user.id,
        name: b.user.name,
        avatarUrl: b.user.avatarUrl,
        hasApiKey: !!b.user.apiKey,
        isActive: b.user.isActive,
      })),
    },
  });
});

// 연동 봇 생성 — 봇 유저 + WebhookBot 생성, apiKey를 1회 반환.
export const POST = withErrorHandler(async (req: Request, { params }: Ctx) => {
  const { classId } = await params;
  const denied = await requireManager(classId);
  if (denied) return denied;

  const cls = await prisma.class.findUnique({ where: { id: classId } });
  if (!cls) return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Class not found' } }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const name: string = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 1 || name.length > 40) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '봇 이름은 1-40자' } }, { status: 400 });
  }

  const apiKey = randomUUID();
  const passwordHash = await hash(randomUUID(), 12);
  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: `webhook-bot-${randomUUID()}@campfire.internal`,
        name,
        passwordHash,
        globalRole: 'BOT',
        apiKey,
      },
    });
    const wb = await tx.webhookBot.create({ data: { classId, userId: user.id } });
    return { wb, user };
  });

  return NextResponse.json({
    data: {
      bot: { id: created.wb.id, userId: created.user.id, name: created.user.name, avatarUrl: created.user.avatarUrl, hasApiKey: true, isActive: true },
      // apiKey는 이 응답에서만 평문 노출.
      apiKey,
    },
  }, { status: 201 });
});
