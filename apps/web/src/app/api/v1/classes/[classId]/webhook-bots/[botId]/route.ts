import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { requireManager, findClassWebhookBot } from '../_lib';

type Ctx = { params: Promise<{ classId: string; botId: string }> };

// 연동 봇 이름/아바타 수정
export const PATCH = withErrorHandler(async (req: Request, { params }: Ctx) => {
  const { classId, botId } = await params;
  const denied = await requireManager(classId);
  if (denied) return denied;

  const bot = await findClassWebhookBot(classId, botId);
  if (!bot) return NextResponse.json({ error: { code: 'NOT_FOUND', message: '봇을 찾을 수 없습니다' } }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const name: string | undefined = typeof body.name === 'string' ? body.name.trim() : undefined;
  const avatarUrl: string | null | undefined =
    body.avatarUrl === null ? null : typeof body.avatarUrl === 'string' ? body.avatarUrl : undefined;

  if (name !== undefined && (name.length < 1 || name.length > 40)) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '봇 이름은 1-40자' } }, { status: 400 });
  }

  const update: Record<string, unknown> = {};
  if (name !== undefined) update['name'] = name;
  if (avatarUrl !== undefined) update['avatarUrl'] = avatarUrl;
  if (Object.keys(update).length > 0) {
    await prisma.user.update({ where: { id: bot.userId }, data: update });
  }

  const u = await prisma.user.findUnique({ where: { id: bot.userId }, select: { id: true, name: true, avatarUrl: true, apiKey: true, isActive: true } });
  return NextResponse.json({
    data: { bot: { id: bot.id, userId: u!.id, name: u!.name, avatarUrl: u!.avatarUrl, hasApiKey: !!u!.apiKey, isActive: u!.isActive } },
  });
});

// 연동 봇 삭제 — WebhookBot 행 제거 + 봇 유저 비활성화·키 폐기(메시지 이력 보존).
export const DELETE = withErrorHandler(async (_req: Request, { params }: Ctx) => {
  const { classId, botId } = await params;
  const denied = await requireManager(classId);
  if (denied) return denied;

  const bot = await findClassWebhookBot(classId, botId);
  if (!bot) return NextResponse.json({ error: { code: 'NOT_FOUND', message: '봇을 찾을 수 없습니다' } }, { status: 404 });

  await prisma.$transaction(async (tx) => {
    await tx.webhookBot.delete({ where: { id: bot.id } });
    await tx.user.update({ where: { id: bot.userId }, data: { isActive: false, apiKey: null } });
  });

  return NextResponse.json({ data: { ok: true } });
});
