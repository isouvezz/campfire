import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { randomUUID } from 'crypto';
import { withErrorHandler } from '@/lib/api-error';
import { requireManager, findClassWebhookBot } from '../../_lib';

type Ctx = { params: Promise<{ classId: string; botId: string }> };

// 연동 봇 API 키 재발급 — 새 키 생성 후 1회 반환. 기존 키는 즉시 무효화.
export const POST = withErrorHandler(async (_req: Request, { params }: Ctx) => {
  const { classId, botId } = await params;
  const denied = await requireManager(classId);
  if (denied) return denied;

  const bot = await findClassWebhookBot(classId, botId);
  if (!bot) return NextResponse.json({ error: { code: 'NOT_FOUND', message: '봇을 찾을 수 없습니다' } }, { status: 404 });

  const apiKey = randomUUID();
  await prisma.user.update({ where: { id: bot.userId }, data: { apiKey, isActive: true } });

  return NextResponse.json({ data: { apiKey } });
});
