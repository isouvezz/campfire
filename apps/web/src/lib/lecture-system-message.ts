import { prisma } from '@/lib/prisma';
import { getEmitter } from '@/lib/socket-emitter';
import { getOrCreateLectureChannel } from '@/lib/lecture-chat-channel';

// 모든 클래스의 강의 개폐 시스템 메시지를 보내는 단일 전역 봇 — 클래스별 ClassBot(자동메시지용)과 분리.
// 정체성을 "강의 봇" 하나로 통일해 클래스마다 봇 유저가 난립하지 않게 한다.
// export: 다른 봇 선택 쿼리(입퇴장 알림봇 등)가 강의 봇을 오선택하지 않도록 제외 필터에 사용.
export const LECTURE_BOT_EMAIL = 'lecture-bot@campfire.internal';
const LECTURE_BOT_NAME = '강의 봇';

/** 강의 봇 userId(없으면 null) — 강의 개폐 시스템 메시지를 unread 집계에서 제외하는 데 사용. */
export async function getLectureBotId(): Promise<string | null> {
  const bot = await prisma.user.findUnique({ where: { email: LECTURE_BOT_EMAIL }, select: { id: true } });
  return bot?.id ?? null;
}

export type LectureSystemEvent = 'open' | 'close';

/** 강의 시스템 메시지 문구 — 순수 함수(테스트 용이). */
export function lectureSystemMessageContent(event: LectureSystemEvent): string {
  return event === 'open' ? '🎬 강의가 시작되었습니다.' : '🛑 강의가 종료되었습니다.';
}

/**
 * 전역 "강의 봇" 유저 get-or-create. upsert로 동시 개폐 레이스(email 유니크 충돌)를 흡수.
 * passwordHash·apiKey는 불필요(로그인·bot/send API 경로를 타지 않고 서버에서 직접 메시지 생성).
 */
async function getOrCreateLectureBot(): Promise<{ id: string; name: string; avatarUrl: string | null }> {
  return prisma.user.upsert({
    where: { email: LECTURE_BOT_EMAIL },
    update: {},
    create: { email: LECTURE_BOT_EMAIL, name: LECTURE_BOT_NAME, globalRole: 'BOT' },
    select: { id: true, name: true, avatarUrl: true },
  });
}

/**
 * 강의 개폐 시 강의 채팅(LECTURE 채널)에 시스템 메시지를 봇 발신으로 게시한다.
 * - DB 영속: 나중에 채팅을 여는 사람(late-joiner)도 보이게.
 * - 소켓 broadcast(`chat:message:received`): 접속 중인 클라이언트에 즉시 표시(bot/send와 동일 페이로드).
 * best-effort — 게시 실패가 강의 개폐 본 흐름을 깨지 않도록 swallow.
 */
export async function postLectureSystemMessage(classId: string, event: LectureSystemEvent): Promise<void> {
  try {
    const channelId = await getOrCreateLectureChannel(classId);
    const bot = await getOrCreateLectureBot();
    const content = lectureSystemMessageContent(event);
    const message = await prisma.message.create({
      data: { channelId, userId: bot.id, content },
      select: { id: true, createdAt: true },
    });
    const emitter = await getEmitter();
    emitter.to(`channel:${channelId}`).emit('chat:message:received', {
      id: message.id,
      channelId,
      userId: bot.id,
      userName: bot.name,
      userAvatarUrl: bot.avatarUrl,
      userRole: null,
      isBot: true,
      content,
      attachments: [],
      createdAt: message.createdAt.toISOString(),
      // 강의 개폐 시스템 메시지는 사이드바 unread 신호를 만들지 않는다(클라 useUnreadCounts가 skip).
      skipUnread: true,
    });
  } catch (err) {
    console.error('[lecture-system-message] post failed', { classId, event, err });
  }
}
