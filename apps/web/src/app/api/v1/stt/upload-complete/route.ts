/**
 * POST /api/v1/stt/upload-complete
 *
 * Daglo 도커가 세션 종료 + OCI 업로드를 마치면 호출하는 callback.
 * docs/stt-pipeline.md § 5.2, § 6 (T+91min+5s 부근) 참조.
 *
 * 요청:
 *   { sessionToken, classId, segmentSeq, ociKey, durationMs, messageCount, participantCount }
 *   헤더 X-Stt-Signature: HMAC-SHA256 of `${STT_CALLBACK_SECRET}:${rawBody}`
 *
 * 응답 200: { data: { ok: true } }
 *
 * 인증: same-origin 검증 우회 — Daglo 도커 cross-origin이라 자체 시그니처로 인증.
 *
 * Phase 1 PoC 범위: 슬롯 회수 + 로깅. Phase 2에서 SttTranscript/SttSegment 레코드 생성.
 */
import { NextResponse } from 'next/server';
import { releaseSlot, verifyCallbackSignature, verifySessionToken } from '@/lib/stt-pool';

interface UploadCompleteBody {
  sessionToken?: string;
  classId?: string;
  segmentSeq?: number;
  ociKey?: string;
  durationMs?: number;
  messageCount?: number;
  participantCount?: number;
}

export async function POST(req: Request): Promise<NextResponse> {
  // raw body를 먼저 읽어야 시그니처 검증 가능
  const rawBody = await req.text();
  const signature = req.headers.get('x-stt-signature');

  if (!verifyCallbackSignature(rawBody, signature)) {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: 'Invalid signature' } },
      { status: 403 },
    );
  }

  let body: UploadCompleteBody;
  try {
    body = JSON.parse(rawBody) as UploadCompleteBody;
  } catch {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'Invalid JSON body' } },
      { status: 400 },
    );
  }

  if (!body.sessionToken || !body.classId || !body.ociKey) {
    return NextResponse.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'sessionToken, classId, ociKey required',
        },
      },
      { status: 400 },
    );
  }

  const verified = await verifySessionToken(body.sessionToken);
  if (!verified) {
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Invalid or expired session token' } },
      { status: 401 },
    );
  }
  if (verified.classId !== body.classId) {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: 'Token/classId mismatch' } },
      { status: 403 },
    );
  }

  // 슬롯 회수
  await releaseSlot(body.classId, verified.dagloId);

  // Phase 1: 콘솔 로깅. Phase 2에서 SttTranscript/SttSegment INSERT.
  // (logger 모듈 도입 전까지 console.warn으로. info 레벨은 lint 금지)
  console.warn('[stt:upload-complete]', {
    classId: body.classId,
    dagloId: verified.dagloId,
    segmentSeq: body.segmentSeq ?? verified.segmentSeq,
    ociKey: body.ociKey,
    durationMs: body.durationMs,
    messageCount: body.messageCount,
    participantCount: body.participantCount,
  });

  return NextResponse.json({ data: { ok: true } });
}
