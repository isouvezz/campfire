import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';

/**
 * ALEX(AI 튜터) 봇 user id를 resolve. 우선순위:
 *   1) env ALEX_BOT_USER_ID (운영/명시 설정 — DB 조회 없음)
 *   2) globalRole='BOT' && name='ALEX' 폴백 (로컬 개발 편의 — 봇이 여럿이라 name으로 특정)
 * 둘 다 실패하면 null.
 *
 * ALEX DM은 전용 진입점(/api/v1/dm/alex)으로만 시작하고 DM 목록(GET /api/v1/dm)에선 제외하므로,
 * 양쪽이 동일한 봇 id 판별을 공유하도록 여기로 추출.
 */
export async function resolveAlexBotId(): Promise<string | null> {
  const configured = env.alex.botUserId;
  if (configured) return configured;
  const bot = await prisma.user.findFirst({
    where: { globalRole: 'BOT', name: 'ALEX' },
    select: { id: true },
  });
  return bot?.id ?? null;
}
