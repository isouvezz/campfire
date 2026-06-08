import type { Server } from 'socket.io';
import { prisma } from '../lib/prisma.js';
import { config } from '../config/env.js';
import { getDmParticipants } from '../lib/dm-name.js';
import { callAlex, newAlexReqId } from '../lib/alex/client.js';

/**
 * 방금 저장/브로드캐스트된 사람 메시지가 "ALEX와의 DM"이면, ALEX API를 호출해 답변을
 * ALEX 봇 메시지로 저장하고 채널 room에 브로드캐스트한다.
 *
 * 설계 포인트:
 *  - ALEX는 소켓으로 메시지를 보내지 않고 서버가 직접 prisma.message.create → io.emit 하므로
 *    `chat:message:send` 핸들러 재진입/무한 루프가 없다.
 *  - fire-and-forget(void) — ALEX 응답 지연이 사람 메시지 전송 ack를 막지 않는다.
 *  - 모든 실패는 로그만 남기고 삼킨다 — 사람 메시지 흐름에 영향 0.
 *  - 게이트: botUserId 설정 + DM 채널 + 보낸이가 봇 아님 + 참가자에 봇 포함일 때만 동작
 *    → 일반 채널/일반 DM에는 영향이 전혀 없다.
 *  - 단계별 로그는 reqId(상관 ID)로 묶어, 동시 DM이 와도 요청→응답→게시를 추적할 수 있다.
 */
export function maybeReplyAsAlex(args: {
  io: Server;
  channel: { type: string; name: string; classId: string };
  channelId: string;
  senderId: string;
  senderName: string;
  content: string;
  /** 발신자가 현재 보고 있는 클래스 id(= course_id 후보). 수강 검증 후 채택. */
  contextClassId?: string;
}): void {
  const { io, channel, channelId, senderId, senderName, content, contextClassId } = args;

  const botUserId = config.alex.botUserId;
  if (!botUserId) return;
  if (channel.type !== 'DM') return;
  if (senderId === botUserId) return;
  if (!getDmParticipants(channel.name).includes(botUserId)) return;

  const reqId = newAlexReqId();
  console.log('[alex] DM 감지 → 응답 시작', {
    reqId,
    channelId,
    senderId,
    senderName,
    contentLen: content.length,
    content: content.replace(/\s+/g, ' ').trim().slice(0, 120),
  });

  void (async () => {
    // user_id: glob 신원은 SSO 로그인 시 생기는 ExternalIdentity(provider=SAAS).externalId.
    // 비SSO 계정(이메일/비번·로컬 시드)은 glob user_id가 없으므로 username(표시명)으로 폴백한다
    // — 클래스챗과 동일 관례. 이렇게 하면 SSO/비SSO 모두 ALEX 응답이 동작한다.
    const identity = await prisma.externalIdentity.findFirst({
      where: { userId: senderId, provider: 'SAAS' },
      select: { externalId: true },
    });
    const userId = identity?.externalId ?? senderName;
    if (!identity) {
      console.warn('[alex] ExternalIdentity(SAAS) 없음 — username으로 폴백', { reqId, channelId, senderId, username: senderName });
    }

    // course_id: campfire Class.id == glob course_id(예: "kdt-python-1st"). 발신자가 지금 보고 있는
    // 클래스(contextClassId)를 우선 쓰되, 클라이언트가 보낸 값이라 실제 수강을 검증한다(타 코스 조회 차단).
    // 미전달/미수강이면 DM 채널 생성 시 박힌 classId로 폴백(그 클래스는 생성자=발신자가 수강 중).
    let courseId = channel.classId;
    if (contextClassId && contextClassId !== channel.classId) {
      const enrolled = await prisma.enrollment.findUnique({
        where: { userId_classId: { userId: senderId, classId: contextClassId } },
        select: { classId: true },
      });
      if (enrolled) courseId = contextClassId;
      else console.warn('[alex] contextClassId 미수강 → 채널 classId로 폴백', { reqId, channelId, contextClassId });
    }
    console.log('[alex] 매핑 결정', { reqId, channelId, userId, courseId });

    // "ALEX가 입력 중…" — 기존 typing 인디케이터 재사용. 프론트가 3초 후 자동 만료하므로
    // 답변(보통 ~9초)이 올 때까지 2초마다 재발신하고, 끝나면(성공/실패 무관) stop.
    const typingPayload = { channelId, userId: botUserId, userName: 'ALEX' };
    io.to(`channel:${channelId}`).emit('chat:typing', typingPayload);
    const typingTimer = setInterval(() => {
      io.to(`channel:${channelId}`).emit('chat:typing', typingPayload);
    }, 2000);
    console.log('[alex] typing 시작', { reqId, channelId });
    const stopTyping = (): void => {
      clearInterval(typingTimer);
      io.to(`channel:${channelId}`).emit('chat:typing:stop', { channelId, userId: botUserId });
      console.log('[alex] typing 종료', { reqId, channelId });
    };

    const startedAt = Date.now();
    try {
      const result = await callAlex({ query: content, userId, courseId, username: senderName, reqId });
      if (!result?.answer) {
        console.warn('[alex] 답변 없음 → 게시 생략', {
          reqId,
          channelId,
          durationMs: Date.now() - startedAt,
        });
        return;
      }

      const reply = await prisma.message.create({
        data: { channelId, userId: botUserId, content: result.answer },
        include: { user: { select: { id: true, name: true, avatarUrl: true } } },
      });
      console.log('[alex] 봇 메시지 저장 → 브로드캐스트', {
        reqId,
        channelId,
        messageId: reply.id,
        answerLen: result.answer.length,
        durationMs: Date.now() - startedAt,
      });

      io.to(`channel:${channelId}`).emit('chat:message:received', {
        id: reply.id,
        channelId: reply.channelId,
        userId: reply.user.id,
        userName: reply.user.name,
        userAvatarUrl: reply.user.avatarUrl,
        userRole: null,
        // 봇 표식 — 실시간 도착 메시지에서도 프로필 팝업이 ALEX를 봇으로 인식(DM/멘션 액션 숨김)하도록.
        isBot: true,
        content: reply.content,
        createdAt: reply.createdAt.toISOString(),
        attachments: [],
        mentionedUserIds: [],
        mentionsEveryone: false,
        isDirectMessage: true,
      });
    } finally {
      stopTyping();
    }
  })().catch((e) => console.error('[alex] DM reply failed', { reqId, channelId }, e));
}
