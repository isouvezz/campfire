import { prisma } from '@/lib/prisma';

/**
 * 메시지 author 직렬화 단일 출처.
 *
 * 여러 메시지 엔드포인트(channels/messages, .../context, messages/thread, channels/pins)가
 * author(userId/userName/userAvatarUrl/userRole/isBot)를 손수 직렬화하다 드리프트가 발생했다
 * (context·pins가 userRole 누락 → 검색·permalink 입장 시 권한 사용자가 일반 수강생처럼 보임).
 * 모든 엔드포인트가 본 헬퍼를 경유해 동일 규칙을 쓰도록 강제한다.
 */

/** serializeMessageAuthor가 요구하는 user 최소 형태 — prisma select에 globalRole 포함 필수(isBot 판정). */
export interface MessageAuthorUser {
  id: string;
  name: string;
  avatarUrl: string | null;
  globalRole: string;
}

/**
 * 클래스 역할 맵 — userId → enrollment.role. 메시지 작성자들의 클래스 역할을 1회 배치 조회.
 * classId가 null(DM)이거나 userIds가 비면 빈 맵(모두 userRole=null).
 */
export async function buildClassRoleMap(
  classId: string | null | undefined,
  userIds: string[],
): Promise<Map<string, string>> {
  const roleMap = new Map<string, string>();
  if (!classId || userIds.length === 0) return roleMap;
  const enrollments = await prisma.enrollment.findMany({
    where: { classId, userId: { in: userIds } },
    select: { userId: true, role: true },
  });
  for (const e of enrollments) roleMap.set(e.userId, e.role);
  return roleMap;
}

/**
 * 메시지 author 필드 직렬화. 메시지 DTO에 spread해서 사용한다.
 * `userRole`은 클래스 역할(이름색·권한뱃지 소스), `isBot`은 globalRole 기반.
 */
export function serializeMessageAuthor(user: MessageAuthorUser, roleMap: Map<string, string>): {
  userId: string;
  userName: string;
  userAvatarUrl: string | null;
  userRole: string | null;
  isBot: boolean;
} {
  return {
    userId: user.id,
    userName: user.name,
    userAvatarUrl: user.avatarUrl,
    userRole: roleMap.get(user.id) ?? null,
    isBot: user.globalRole === 'BOT',
  };
}
