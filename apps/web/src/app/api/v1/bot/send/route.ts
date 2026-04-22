import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

// 봇 메시지 전송 (API 키 인증)
export const POST = withErrorHandler(async (req: Request) => {
  const apiKey = req.headers.get('x-api-key');

  if (!apiKey) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'API key required (x-api-key header)' } }, { status: 401 });
  }

  // API 키로 봇 유저 확인
  const bot = await prisma.user.findUnique({
    where: { apiKey },
    select: { id: true, name: true, globalRole: true },
  });

  if (!bot || bot.globalRole !== 'BOT') {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Invalid API key' } }, { status: 401 });
  }

  const body = (await req.json()) as { channelId?: string; content?: string };

  if (!body.channelId || !body.content) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'channelId and content required' } }, { status: 400 });
  }

  if (body.content.length > 2000) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Content too long (max 2000)' } }, { status: 400 });
  }

  // 채널 존재 확인
  const channel = await prisma.channel.findUnique({ where: { id: body.channelId } });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  // 메시지 저장
  const message = await prisma.message.create({
    data: {
      channelId: body.channelId,
      userId: bot.id,
      content: body.content,
    },
    include: { user: { select: { id: true, name: true, globalRole: true } } },
  });

  return NextResponse.json({
    data: {
      id: message.id,
      channelId: message.channelId,
      userId: message.user.id,
      userName: message.user.name,
      isBot: message.user.globalRole === 'BOT',
      content: message.content,
      createdAt: message.createdAt.toISOString(),
    },
  }, { status: 201 });
});
