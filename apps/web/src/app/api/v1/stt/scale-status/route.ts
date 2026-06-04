/**
 * POST /api/v1/stt/scale-status
 *
 * STT 호스트 리코실러가 컨테이너 헬스 확인 후 up/down을 보고.
 * 인증: HMAC (X-Stt-Signature, STT_CALLBACK_SECRET).
 *
 * 요청: { statuses: [{ dagloId: string, status: 'up'|'down' }, ...] }
 * 응답 200: { data: { updated: number } }
 */
import { NextResponse } from 'next/server';
import { markDagloDown, markDagloUp, verifyCallbackSignature } from '@/lib/stt-pool';

interface StatusItem {
  dagloId?: string;
  status?: string;
}
interface ScaleStatusBody {
  statuses?: StatusItem[];
}

export async function POST(req: Request): Promise<NextResponse> {
  const rawBody = await req.text();
  const signature = req.headers.get('x-stt-signature');
  if (!verifyCallbackSignature(rawBody, signature)) {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: 'Invalid signature' } },
      { status: 403 },
    );
  }

  let body: ScaleStatusBody;
  try {
    body = JSON.parse(rawBody) as ScaleStatusBody;
  } catch {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'Invalid JSON body' } },
      { status: 400 },
    );
  }

  let updated = 0;
  for (const item of body.statuses ?? []) {
    if (!item.dagloId) continue;
    if (item.status === 'up') {
      await markDagloUp(item.dagloId);
      updated += 1;
    } else if (item.status === 'down') {
      await markDagloDown(item.dagloId);
      updated += 1;
    }
  }

  return NextResponse.json({ data: { updated } });
}
