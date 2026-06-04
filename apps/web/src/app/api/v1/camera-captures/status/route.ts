import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { hasCameraClaim } from '@/lib/camera-claim';

const SAFE = /^[A-Za-z0-9_-]{1,64}$/;

export async function GET(req: Request): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const jobId = new URL(req.url).searchParams.get('jobId');
  if (!jobId || !SAFE.test(jobId)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'jobId required' } }, { status: 400 });
  }
  // 캡쳐 완료(업로드된 레코드) 또는 카메라 켜짐 클레임(업로드 전이라도) 중 하나라도 있으면 "처리됨".
  // → 다른 기기 카메라가 켜져만 있어도 OFF 기기는 알림을 띄우지 않는다(업로드 속도·성공 무관).
  const [captured, claimed] = await Promise.all([
    prisma.capture.findUnique({
      where: { userId_jobId: { userId: session.user.id, jobId } },
      select: { id: true },
    }),
    hasCameraClaim(session.user.id, jobId),
  ]);
  return NextResponse.json({ data: { captured: !!captured || claimed } });
}
