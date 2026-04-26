import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { withErrorHandler } from '@/lib/api-error';

type RouteContext = { params: Promise<{ classId: string }> };

export const GET = withErrorHandler(async (_req: NextRequest, _ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  // VoiceParticipation 모델이 아직 없으므로 빈 배열 반환
  // Phase 2에서 출석 추적 모델 추가 후 구현
  return NextResponse.json({ data: [] });
});
