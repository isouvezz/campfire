import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';
import { getEmitter } from '@/lib/socket-emitter';
import { getMaxMessageLength, getMaxUploadSizeBytes, getAllowedMimeTypes } from '@/lib/system-settings';

/**
 * 일괄 공지 — 선택된 클래스의 ANNOUNCEMENT 채널에 메시지를 한 번에 게시.
 *
 * 계약 (admin/broadcast/page.tsx와 일치):
 *   { message: string, classIds: string[], attachments?: Attachment[] }
 *
 * 정책: ANNOUNCEMENT 타입 채널만 대상. 클래스마다 일반 토픽 채널 구성이
 * 다르므로 TEXT 전체에 broadcast하면 노이즈 — 공지는 항상 ANNOUNCEMENT.
 *
 * 첨부 정책: site.maxUploadSize / site.allowedFileTypes 동적 적용 (/api/v1/upload와 동일).
 * 동일 첨부 URL을 N개 채널의 message에 참조 (각 message에 attachment row 별개 생성).
 */
interface AttachmentInput {
  fileName: string;
  fileSize: number;
  mimeType: string;
  url: string;
}

export const POST = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const body = await req.json() as { message?: string; classIds?: string[]; attachments?: AttachmentInput[] };
  const message = body.message?.trim();
  const classIds = body.classIds ?? [];
  const rawAttachments = body.attachments;

  if (!message || message.length === 0) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'message는 필수입니다' } },
      { status: 400 },
    );
  }

  const maxMessageLength = await getMaxMessageLength();
  if (message.length > maxMessageLength) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: `message는 ${maxMessageLength}자 이내여야 합니다` } },
      { status: 400 },
    );
  }

  if (!Array.isArray(classIds) || classIds.length === 0) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: '대상 클래스를 1개 이상 선택해야 합니다' } },
      { status: 400 },
    );
  }

  // 첨부 검증 — site.maxUploadSize / site.allowedFileTypes 동적 적용 (/api/v1/upload와 동일).
  // 정상 흐름에서는 /api/v1/upload가 이미 1차 게이트하므로 여기는 forged request 방어.
  const incoming = rawAttachments ?? [];
  if (incoming.length > 0) {
    const maxSizeBytes = await getMaxUploadSizeBytes();
    const allowedMime = await getAllowedMimeTypes();
    const maxSizeMB = Math.round(maxSizeBytes / (1024 * 1024));
    for (const a of incoming) {
      try { new URL(a.url); } catch {
        return NextResponse.json(
          { error: { code: 'BAD_REQUEST', message: `첨부 URL이 유효하지 않습니다: ${a.fileName ?? '(이름 없음)'}` } },
          { status: 400 },
        );
      }
      const size = Number(a.fileSize) || 0;
      if (size > maxSizeBytes) {
        return NextResponse.json(
          { error: { code: 'BAD_REQUEST', message: `첨부 ${a.fileName ?? ''} 크기가 ${maxSizeMB}MB를 초과합니다` } },
          { status: 400 },
        );
      }
      if (!allowedMime.has(String(a.mimeType ?? ''))) {
        return NextResponse.json(
          { error: { code: 'BAD_REQUEST', message: `첨부 ${a.fileName ?? ''} 형식이 허용되지 않습니다 (${a.mimeType ?? '미지정'})` } },
          { status: 400 },
        );
      }
    }
  }
  const attachmentData = incoming.map((a) => ({
    fileName: String(a.fileName ?? '').slice(0, 255),
    fileSize: Number(a.fileSize) || 0,
    mimeType: String(a.mimeType ?? 'application/octet-stream').slice(0, 127),
    url: a.url,
  }));

  // 선택된 클래스의 ANNOUNCEMENT 채널을 한 번에 조회
  const channels = await prisma.channel.findMany({
    where: {
      classId: { in: classIds },
      type: 'ANNOUNCEMENT',
    },
    select: { id: true, classId: true, name: true },
  });

  if (channels.length === 0) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: '대상 공지 채널을 찾을 수 없습니다 (선택한 클래스에 ANNOUNCEMENT 채널 없음)' } },
      { status: 404 },
    );
  }

  // 보낸 사람 정보 조회 — socket payload 구성용
  const sender = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, avatarUrl: true },
  });

  // 트랜잭션으로 일괄 메시지 생성 (첨부 nested create 포함)
  const messages = await prisma.$transaction(
    channels.map((c) =>
      prisma.message.create({
        data: {
          channelId: c.id,
          userId: session.user.id,
          content: message,
          ...(attachmentData.length > 0 ? {
            attachments: {
              create: attachmentData.map((a) => ({
                fileName: a.fileName,
                fileSize: a.fileSize,
                mimeType: a.mimeType,
                url: a.url,
              })),
            },
          } : {}),
        },
        select: {
          id: true,
          channelId: true,
          createdAt: true,
          attachments: { select: { id: true, fileName: true, fileSize: true, mimeType: true, url: true } },
        },
      }),
    ),
  );

  // 실시간 전달 — api의 socket.io 룸으로 이벤트 발행 (redis emitter)
  // 각 채널의 'channel:${channelId}' 룸에 chat:message:received emit
  // → 클라이언트의 useUnreadCounts가 받아서 unread 카운터 증가 (sidebar 표시)
  // → MessageList도 받아서 실시간 렌더 (해당 채널을 보고 있다면)
  try {
    const emitter = await getEmitter();
    for (const m of messages) {
      emitter.to(`channel:${m.channelId}`).emit('chat:message:received', {
        id: m.id,
        channelId: m.channelId,
        userId: sender?.id ?? session.user.id,
        userName: sender?.name ?? '관리자',
        userAvatarUrl: sender?.avatarUrl ?? null,
        userRole: 'ADMIN',
        content: message,
        createdAt: m.createdAt.toISOString(),
        attachments: m.attachments,
      });
    }
  } catch (err) {
    // 실패해도 DB에는 메시지 적재됐으니 다음 새로고침에서 보임 — 치명적이지 않음
    console.error('[broadcast] socket emit failed', err);
  }

  await logAudit({
    userId: session.user.id,
    action: 'broadcast.send',
    details: {
      classIds,
      channelCount: channels.length,
      messageCount: messages.length,
      attachmentCount: attachmentData.length,
      contentPreview: message.slice(0, 100),
    },
  });

  return NextResponse.json({
    data: {
      messages,
      channelCount: channels.length,
      classCount: new Set(channels.map((c) => c.classId)).size,
    },
  }, { status: 201 });
});
