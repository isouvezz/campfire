/**
 * GET /api/v1/stt/health
 *
 * STT 풀의 runtime 상태 조회. 관리자 패널에서 사용 + 운영 모니터링.
 * docs/stt-pipeline.md § 5.2 참조.
 *
 * 응답 200:
 *   {
 *     data: {
 *       enabled: boolean,
 *       pool: [{ id, url, maxSlots, status, slotsUsed, slotsFree }, ...],
 *       totalSlots: number,
 *       usedSlots: number,
 *       freeSlots: number,
 *     }
 *   }
 *
 * 권한: ADMIN만.
 */
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { withErrorHandler } from '@/lib/api-error';
import { env } from '@/lib/env';
import { getPoolStatus } from '@/lib/stt-pool';
import { isSttEnabled } from '@/lib/system-settings';

export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } },
      { status: 401 },
    );
  }
  if (session.user.role !== 'ADMIN') {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: 'Admin only' } },
      { status: 403 },
    );
  }

  const enabled = env.stt.enabled === 'true' && (await isSttEnabled());
  const pool = await getPoolStatus();

  const totalSlots = pool.reduce((sum, p) => sum + p.maxSlots, 0);
  const usedSlots = pool.reduce((sum, p) => sum + p.slotsUsed, 0);

  return NextResponse.json({
    data: {
      enabled,
      pool,
      totalSlots,
      usedSlots,
      freeSlots: totalSlots - usedSlots,
    },
  });
});
