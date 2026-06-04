import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { setCameraClaim } from '@/lib/camera-claim';

const SAFE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * 카메라 켜진 기기가 capture-request를 받는 즉시 호출 — "이 유저는 이 job에 카메라 켜진 기기 있음"을
 * Redis에 기록(TTL). OFF 기기의 알림 억제 판정(status)이 이 클레임을 본다.
 * best-effort: 캡쳐 본 흐름과 독립.
 */
export async function POST(req: Request): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  let jobId: unknown;
  try {
    ({ jobId } = (await req.json()) as { jobId?: unknown });
  } catch {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'invalid body' } }, { status: 400 });
  }
  if (typeof jobId !== 'string' || !SAFE.test(jobId)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'jobId required' } }, { status: 400 });
  }
  await setCameraClaim(session.user.id, jobId);
  return NextResponse.json({ data: { ok: true } });
}
