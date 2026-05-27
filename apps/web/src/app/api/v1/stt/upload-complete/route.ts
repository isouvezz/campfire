/**
 * POST /api/v1/stt/upload-complete
 *
 * Daglo 호스트의 sidecar uploader가 OCI 업로드를 마치면 호출하는 callback.
 * docs/stt-pipeline.md § 5.2, § 5.6, § 6 참조.
 *
 * 요청:
 *   { sessionToken, classId, segmentSeq, ociKey, durationMs?, messageCount?,
 *     participantCount?, startedAt?, endedAt? }
 *   헤더 X-Stt-Signature: sha256=<HMAC-SHA256 of rawBody using STT_CALLBACK_SECRET>
 *
 * 응답 200: { data: { transcriptId, segmentId } }
 *
 * 인증: same-origin 검증 우회 — sidecar(다른 호스트) cross-origin이라 HMAC으로 인증.
 *
 * 동작:
 *   1. HMAC 시그니처 검증 (prod fail-closed, dev fail-open)
 *   2. sessionToken verify → classId/dagloId/segmentSeq 추출
 *   3. SttTranscript lazy upsert (같은 classId의 active(IN_PROGRESS) row reuse, 없으면 신규)
 *   4. SttSegment row 생성 (transcriptId + segmentSeq unique)
 *   5. SttTranscript.segmentCount/durationMs/messageCount/participantCount 누적
 *   6. Redis 슬롯 회수
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { releaseSlot, verifyCallbackSignature, verifySessionToken } from '@/lib/stt-pool';

interface UploadCompleteBody {
  sessionToken?: string;
  classId?: string;
  segmentSeq?: number;
  ociKey?: string;
  durationMs?: number;
  messageCount?: number;
  participantCount?: number;
  startedAt?: string;
  endedAt?: string;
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

  const segmentSeq = body.segmentSeq ?? verified.segmentSeq;
  const { dagloId } = verified;

  // SttTranscript lazy upsert — 같은 classId의 가장 최근 IN_PROGRESS row reuse, 없으면 신규.
  // 명시적 종료(COMPLETED 전환)는 Phase 2 LiveKit room_finished webhook이 담당.
  const transcript = await prisma.$transaction(async (tx) => {
    const existing = await tx.sttTranscript.findFirst({
      where: { classId: body.classId!, status: 'IN_PROGRESS' },
      orderBy: { createdAt: 'desc' },
    });

    if (existing) return existing;

    return tx.sttTranscript.create({
      data: {
        classId: body.classId!,
        // PoC sessionId — classId + 시간 기반 단순 식별자. Phase 2에서 sidecar/Daglo가 발급한 ID로 교체.
        sessionId: `${body.classId}-${Date.now()}`,
        status: 'IN_PROGRESS',
      },
    });
  });

  // SttSegment upsert by (transcriptId, segmentSeq) — sidecar 재시도가 중복 row 안 만들도록 멱등.
  const segment = await prisma.sttSegment.upsert({
    where: {
      transcriptId_segmentSeq: { transcriptId: transcript.id, segmentSeq },
    },
    create: {
      transcriptId: transcript.id,
      segmentSeq,
      dagloId,
      ociKey: body.ociKey,
      durationMs: body.durationMs ?? null,
      messageCount: body.messageCount ?? null,
      startedAt: body.startedAt ? new Date(body.startedAt) : null,
      endedAt: body.endedAt ? new Date(body.endedAt) : null,
    },
    update: {
      ociKey: body.ociKey,
      durationMs: body.durationMs ?? undefined,
      messageCount: body.messageCount ?? undefined,
      endedAt: body.endedAt ? new Date(body.endedAt) : undefined,
    },
  });

  // Transcript 누계 갱신 — Phase 2 머지 잡 진입 전까지의 진행 지표.
  await prisma.sttTranscript.update({
    where: { id: transcript.id },
    data: {
      segmentCount: { increment: 1 },
      durationMs:
        body.durationMs != null
          ? { increment: body.durationMs }
          : undefined,
      messageCount:
        body.messageCount != null
          ? { increment: body.messageCount }
          : undefined,
      participantCount: body.participantCount ?? undefined,
    },
  });

  // Redis 슬롯 회수 — 다음 강의가 같은 도커 도착하도록.
  await releaseSlot(body.classId, dagloId);

  return NextResponse.json({
    data: { transcriptId: transcript.id, segmentId: segment.id },
  });
}
