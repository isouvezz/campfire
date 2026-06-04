/**
 * POST /api/v1/stt/scale-target
 *
 * STT 호스트 리코실러가 폴링하는 희망상태 엔드포인트.
 * 인증: HMAC (X-Stt-Signature, STT_CALLBACK_SECRET) — upload-complete와 동일.
 *
 * 응답 200: { data: { enabled, running, desiredCount, activeClasses } }
 *   - enabled=false 또는 running=null이면 리코실러는 아무것도 하지 않음.
 */
import { NextResponse } from 'next/server';
import { computeScaleTarget, verifyCallbackSignature } from '@/lib/stt-pool';

export async function POST(req: Request): Promise<NextResponse> {
  const rawBody = await req.text();
  const signature = req.headers.get('x-stt-signature');
  if (!verifyCallbackSignature(rawBody, signature)) {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: 'Invalid signature' } },
      { status: 403 },
    );
  }
  const target = await computeScaleTarget();
  return NextResponse.json({ data: target });
}
