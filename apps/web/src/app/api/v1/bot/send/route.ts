import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isManagementRole } from '@campfire/shared';
import { withErrorHandler } from '@/lib/api-error';
import { getEmitter } from '@/lib/socket-emitter';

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

  // 채널 존재 확인 + 봇 권한 검증
  // 봇 키가 노출되거나 다른 클래스 봇 키를 손에 넣어도, 봇이 해당 클래스에 "등록"된 경우에만
  // 게시 허용. 등록 = enrollment 또는 그 클래스의 ClassBot(자동메시지용)/WebhookBot(연동용).
  // DM 채널 접근 금지.
  const channel = await prisma.channel.findUnique({
    where: { id: body.channelId },
    select: { id: true, type: true, classId: true, isPrivate: true },
  });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }
  if (channel.type === 'DM') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Bots cannot send to DM channels' } }, { status: 403 });
  }
  const botEnrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: bot.id, classId: channel.classId } },
    select: { id: true, role: true },
  });
  let registered = !!botEnrollment;
  if (!registered) {
    const classBot = await prisma.classBot.findFirst({ where: { classId: channel.classId, userId: bot.id }, select: { id: true } });
    registered = !!classBot;
  }
  if (!registered) {
    const webhookBot = await prisma.webhookBot.findFirst({ where: { classId: channel.classId, userId: bot.id }, select: { id: true } });
    registered = !!webhookBot;
  }
  if (!registered) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Bot is not registered in this class' } }, { status: 403 });
  }
  // 공지 채널: 관리 역할(강사·보조강사·매니저)·어드민만 게시 가능 (사람 경로와 동일).
  // 등록만 된 봇(enrollment 없음)은 공지 게시 불가.
  if (channel.type === 'ANNOUNCEMENT' && !(botEnrollment && isManagementRole(botEnrollment.role))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '공지 채널은 강사·보조강사·매니저만 게시할 수 있습니다' } }, { status: 403 });
  }
  // private 채널이면 ChannelMember 등록도 필요
  if (channel.isPrivate) {
    const member = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId: channel.id, userId: bot.id } },
      select: { id: true },
    });
    if (!member) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Bot is not a member of this private channel' } }, { status: 403 });
    }
  }

  // 메시지 저장
  const message = await prisma.message.create({
    data: {
      channelId: body.channelId,
      userId: bot.id,
      content: body.content,
    },
    include: { user: { select: { id: true, name: true, globalRole: true, avatarUrl: true } } },
  });

  // 실시간 브로드캐스트 — 접속 중인 클라이언트에 즉시 표시.
  try {
    const emitter = await getEmitter();
    emitter.to(`channel:${message.channelId}`).emit('chat:message:received', {
      id: message.id,
      channelId: message.channelId,
      userId: message.user.id,
      userName: message.user.name,
      userAvatarUrl: message.user.avatarUrl,
      userRole: null,
      isBot: true,
      content: message.content,
      attachments: [],
      createdAt: message.createdAt.toISOString(),
    });
  } catch (err) {
    console.error('[bot/send] socket broadcast failed:', err);
  }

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
