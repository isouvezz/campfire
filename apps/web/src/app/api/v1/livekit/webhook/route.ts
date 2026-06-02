/**
 * LiveKit webhook 수신 — 운영 이벤트를 AuditLog에 기록.
 *
 * livekit.yml에 webhook URL이 등록되어 있고, 모든 요청은 LIVEKIT_API_KEY로 서명된 JWT
 * Authorization 헤더를 포함한다. WebhookReceiver가 이를 검증.
 *
 * 주의: withErrorHandler를 사용하지 않는다 — 그 래퍼는 same-origin CSRF 검증을 강제하는데,
 * LiveKit 컨테이너에서 오는 webhook은 same-origin이 아니므로 차단된다.
 * WebhookReceiver의 JWT 검증이 이를 대체.
 *
 * AuditLog action 타입:
 *   VIDEO_JOIN          — participant_joined
 *   VIDEO_LEAVE         — participant_left
 *   VIDEO_TRACK_PUBLISH — track_published
 *   VIDEO_TRACK_UNPUBLISH — track_unpublished
 *   VIDEO_ROOM_STARTED  — room_started
 *   VIDEO_ROOM_FINISHED — room_finished
 *   VIDEO_EGRESS_STARTED / VIDEO_EGRESS_ENDED — 녹화 시작/종료
 *   VIDEO_EGRESS_UPDATED — 녹화 status 전이 (status 변경 시점만)
 *
 * userId는 LiveKit identity = session.user.id (token 라우트에서 그렇게 설정).
 */
import { NextRequest, NextResponse } from 'next/server';
import { TrackSource, WebhookReceiver, type WebhookEvent } from 'livekit-server-sdk';
import { logAudit } from '@/lib/audit';
import { env } from '@/lib/env';
import { prisma } from '@/lib/prisma';
import { isRecordingEnabled } from '@/lib/system-settings';
import { scheduleRecordingRetry, startRoomRecordingIfNeeded } from '@/lib/recording-egress';
import { closeLecture } from '@/lib/lecture-lifecycle';
import { shouldCloseLecture } from '@campfire/shared';
import { getRoomServiceClient } from '@/lib/livekit';
import { DwellType, Prisma, RecordingStatus } from '@prisma/client';
import { parseRoomName } from './parse-room-name';
import { releaseSlot } from '@/lib/stt-pool';
import { parseUserId, isViewerIdentity } from '@/lib/livekit-identity';
import { emitVoiceParticipantChanged } from '@/lib/socket-emitter';

// 모듈 lazy init — 미설정 환경(테스트·도커 미배포)에서 import 시 throw 방지.
let cachedReceiver: WebhookReceiver | null = null;
function getReceiver(): WebhookReceiver {
  if (!cachedReceiver) {
    cachedReceiver = new WebhookReceiver(env.livekit.apiKey(), env.livekit.apiSecret());
  }
  return cachedReceiver;
}

// egress_updated는 같은 status로 여러 번 emit 될 수 있음 — status 전이만 audit.
// 메모리 Map (singleton — Next.js dev 핫리로드 시 reset 가능). 운영에선 redis 권장이나
// egress 동시 진행 1~수개 수준이면 충분.
const lastEgressStatus = new Map<string, string>();

export async function POST(req: NextRequest): Promise<NextResponse> {
  let event: WebhookEvent;
  try {
    const body = await req.text();
    const auth = req.headers.get('authorization') ?? '';
    event = await getReceiver().receive(body, auth);
  } catch (err) {
    console.warn('[livekit-webhook] verify failed', err);
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'invalid webhook signature' } },
      { status: 401 },
    );
  }

  const action = mapAction(event.event);
  if (!action) {
    return NextResponse.json({ data: { ignored: event.event } });
  }

  // egress_updated: status 전이 시점만 audit (같은 status 반복 drop)
  if (event.event === 'egress_updated') {
    const egressId = event.egressInfo?.egressId;
    const status = event.egressInfo?.status?.toString();
    if (!egressId || !status) {
      return NextResponse.json({ data: { ignored: 'egress_updated without id/status' } });
    }
    if (lastEgressStatus.get(egressId) === status) {
      return NextResponse.json({ data: { ignored: 'egress_updated same status' } });
    }
    lastEgressStatus.set(egressId, status);
    // egress 종료 시점에 cleanup
    if (status === 'EGRESS_COMPLETE' || status === 'EGRESS_FAILED' || status === 'EGRESS_ABORTED') {
      // 다음 audit 후 size 관리 — 즉시 삭제하지 않음 (재emit 가능)
      setTimeout(() => lastEgressStatus.delete(egressId), 60_000);
    }
  }

  try {
    // raw identity는 viewer 모드일 때 'userId:viewer-xxx' 형식이라 user FK 위반.
    // userId 컬럼은 parseUserId(실 user.id)로, 원본 identity는 details에 보존.
    // mode(publisher/viewer)는 details에 명시 — admin이 user 단위 집계 시 VIDEO_LEAVE 카운트
    // 부정확 회귀 회피 (같은 user의 viewer 입퇴는 별도 카운트 필요).
    const rawIdentity = event.participant?.identity;
    const isViewerMode = rawIdentity ? isViewerIdentity(rawIdentity) : false;
    // 비-유저 참가자(녹화 egress 레코더 등)는 audit user FK 위반 → 실제 user일 때만 userId 설정
    // (원본 identity는 아래 details.participantIdentity에 보존).
    const parsedUserId = rawIdentity ? parseUserId(rawIdentity) : undefined;
    const auditUserId = parsedUserId
      ? (await prisma.user.findUnique({ where: { id: parsedUserId }, select: { id: true } }))?.id
      : undefined;
    await logAudit({
      userId: auditUserId,
      action,
      target: event.room?.name ?? event.egressInfo?.roomName,
      details: {
        event: event.event,
        roomSid: event.room?.sid,
        participantIdentity: rawIdentity,
        participantMode: rawIdentity ? (isViewerMode ? 'viewer' : 'publisher') : undefined,
        participantName: event.participant?.name,
        participantSid: event.participant?.sid,
        // 트랙 풍부화 — 코덱·해상도·simulcast로 품질 분석 가능
        trackSource: event.track?.source,
        trackType: event.track?.type,
        trackSid: event.track?.sid,
        trackMimeType: event.track?.mimeType,
        trackWidth: event.track?.width,
        trackHeight: event.track?.height,
        trackSimulcast: event.track?.simulcast,
        // egress 풍부화 — 종료 후 파일·duration·error 분석
        egressId: event.egressInfo?.egressId,
        egressStatus: event.egressInfo?.status,
        egressStartedAt: event.egressInfo?.startedAt?.toString(),
        egressEndedAt: event.egressInfo?.endedAt?.toString(),
        egressError: event.egressInfo?.error,
        numParticipants: event.room?.numParticipants,
      },
    });
  } catch (err) {
    console.error('[livekit-webhook] audit log failed', err);
  }

  // Recording DB 정합 — egress 이벤트만 처리. AuditLog과 별개의 비동기 시도.
  if (event.event === 'egress_started' || event.event === 'egress_updated' || event.event === 'egress_ended') {
    try {
      await syncRecording(event);
    } catch (err) {
      console.error('[livekit-webhook] recording sync failed', err);
    }
  }

  // Phase 4a Task 10 — LOUNGE / VIDEO_LECTURE DwellSession lifecycle.
  // participant_joined/left에서만 dwell 처리. room_started/finished는 무관 (room 전체 종료
  // 시 LiveKit이 각 참가자에 대해 participant_left를 emit).
  if (event.event === 'participant_joined' || event.event === 'participant_left') {
    try {
      await syncParticipantDwell(event);
    } catch (err) {
      console.error('[livekit-webhook] dwell sync failed', err);
    }
  }

  // 음성 채널 participant_left → voiceParticipant row 즉시 cleanup.
  // 클라이언트 leave REST가 실패하는 케이스(탭 close/네트워크 끊김/모바일 백그라운드)에서도
  // LiveKit이 disconnect를 감지하면 webhook으로 이 경로가 ground truth가 됨.
  // room_finished는 LiveKit이 각 참가자별 participant_left를 먼저 emit하므로 별도 처리 불요지만,
  // 안전망으로 같이 cleanup (room 전체 row 삭제).
  if (event.event === 'participant_left' || event.event === 'room_finished') {
    try {
      await syncVoiceParticipantCleanup(event);
    } catch (err) {
      console.error('[livekit-webhook] voice participant cleanup failed', err);
    }
  }

  // STT 슬롯 회수 — 룸 종료(강의 종료 또는 전원 퇴장) 시 해당 코스 슬롯 반환(누수 방지).
  // participant_left마다 하지 않는 이유: 코스 슬롯은 화자들이 공유(같은 daglo 멱등)하므로
  // 한 명 나가도 남은 사람이 계속 쓴다. room_finished(LiveKit이 빈 룸을 정리할 때 emit)가
  // "전원 퇴장/종료"의 단일 신호다. release하지 않으면 다 쓴 코스가 풀(maxSlots)을 영구 점유.
  if (event.event === 'room_finished' && env.stt.enabled === 'true') {
    try {
      const { classId, channelId } = parseRoomName(event.room?.name ?? '');
      const slotKey = classId ?? channelId;
      if (slotKey) await releaseSlot(slotKey);
    } catch (err) {
      console.error('[livekit-webhook] stt slot release failed', err);
    }
  }

  // 음성 채널 참여자 변동 → channel 룸에 voice:participant:changed 브로드캐스트.
  // 클라이언트 socket emit이 누락되는 급종료(탭 close·네트워크 끊김) 케이스에서도, ground
  // truth 시점(위 cleanup 직후)에 발행해 방 밖 사이드바 관찰자가 폴링(30초) 대기 없이 갱신.
  // joined도 포함 — 입장 직후 클라이언트 emit이 socket 미연결로 누락되는 케이스 보강.
  if (
    event.event === 'participant_joined' ||
    event.event === 'participant_left' ||
    event.event === 'room_finished'
  ) {
    try {
      await broadcastVoiceParticipantChanged(event);
    } catch (err) {
      console.error('[livekit-webhook] voice participant broadcast failed', err);
    }
  }

  // 마지막 모더레이터 퇴장 → 강의 자동 닫힘.
  if (event.event === 'participant_left') {
    try {
      await maybeAutoCloseLecture(event);
    } catch (err) {
      console.error('[livekit-webhook] auto-close lecture failed', err);
    }
  }

  // 자동 녹화 lazy start — 첫 카메라 publish 시점에 egress 시작.
  // createRoom 시 자동 시작이 "Start signal not received" 빈번해서 변경.
  if (event.event === 'track_published') {
    try {
      await maybeStartRecording(event);
    } catch (err) {
      console.error('[livekit-webhook] recording lazy start failed', err);
    }
  }

  return NextResponse.json({ data: { ok: true } });
}

/**
 * track_published 이벤트에서 카메라 publish 감지 시 RoomComposite egress 시작.
 * - class-{classId} 룸만 대상 (lounge·dm·voice 제외)
 * - source가 Camera인 경우만
 * - recording.enabled 시스템 설정 확인
 * - in-progress lock + DB 중복 체크는 startRoomRecordingIfNeeded 내부에서 처리
 */
async function maybeStartRecording(event: WebhookEvent): Promise<void> {
  const roomName = event.room?.name ?? '';
  if (isLoungeRoom(roomName)) return;
  const classMatch = roomName.match(/^class-(.+)$/);
  if (!classMatch?.[1]) return;
  const classId = classMatch[1];

  // 카메라 또는 화면공유 publish 시 trigger (강사가 카메라 없이 화면공유로만 시작하는 케이스 cover)
  const src = event.track?.source;
  if (src !== TrackSource.CAMERA && src !== TrackSource.SCREEN_SHARE) return;

  if (!(await isRecordingEnabled())) return;

  // 강의가 열려 있을 때만 녹화. 닫힌 강의는 녹화하지 않음(개폐 = 녹화 수명주기).
  const cls = await prisma.class.findUnique({
    where: { id: classId },
    select: { lectureOpen: true, lectureAiEnabled: true },
  });
  if (!cls?.lectureOpen) {
    console.warn(`[recording] start skipped — lecture not open: ${classId}`);
    return;
  }

  await startRoomRecordingIfNeeded(roomName, classId, { aiEnabled: cls.lectureAiEnabled });
}

// 라운지 룸은 자동 녹화 대상이 아님 (class-{classId}-lounge 형식).
function isLoungeRoom(roomName: string): boolean {
  return roomName.endsWith('-lounge');
}

/**
 * participant_left → 강의 룸(class-{classId})에 모더레이터가 한 명도 안 남았으면 closeLecture.
 * - lectureOpen=true인 경우만 동작.
 * - 남은 참가자 identity(user.id 또는 'userId:viewer-x')에서 user.id 추출·중복 제거 후
 *   enrollment role 조회 → shouldCloseLecture.
 */
async function maybeAutoCloseLecture(event: WebhookEvent): Promise<void> {
  const roomName = event.room?.name ?? '';
  const classMatch = roomName.match(/^class-(.+)$/);
  if (!classMatch?.[1]) return;
  if (isLoungeRoom(roomName)) return;
  const classId = classMatch[1];

  const cls = await prisma.class.findUnique({ where: { id: classId }, select: { lectureOpen: true } });
  if (!cls?.lectureOpen) return;

  let remainingUserIds: string[];
  try {
    const participants = await getRoomServiceClient().listParticipants(roomName);
    remainingUserIds = [...new Set(participants.map((p) => parseUserId(p.identity)))];
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes('not found')) {
      console.error('[livekit-webhook] listParticipants failed for auto-close', err);
      return;
    }
    remainingUserIds = [];
  }

  const enrollments = remainingUserIds.length > 0
    ? await prisma.enrollment.findMany({
        where: { classId, userId: { in: remainingUserIds } },
        select: { role: true },
      })
    : [];

  // 글로벌 ADMIN은 enrollment 역할과 무관하게 모더레이터로 간주 — 남아 있으면 자동 닫힘 금지.
  // (ADMIN이 진행하는 강의가 다른 참가자 퇴장 때마다 자동 종료돼 전원 강퇴되던 위험 방지.)
  const adminRemaining = remainingUserIds.length > 0
    && (await prisma.user.count({ where: { id: { in: remainingUserIds }, globalRole: 'ADMIN' } })) > 0;

  if (!adminRemaining && shouldCloseLecture(enrollments.map((e) => e.role))) {
    await closeLecture(classId);
  }
}

// egress webhook → Recording 테이블 정합. egressId 단위로 upsert.
// roomName 형식 'class-{classId}'에서 classId 추출. 다른 형식이면 skip
// (auto-egress는 token route에서 'class-{classId}' 룸에만 설정하므로 유효한 케이스).
async function syncRecording(event: WebhookEvent): Promise<void> {
  const info = event.egressInfo;
  if (!info?.egressId) return;
  const roomName = info.roomName ?? '';
  if (isLoungeRoom(roomName)) return; // 라운지 룸은 자동 녹화 대상 아님
  const classMatch = roomName.match(/^class-(.+)$/);
  if (!classMatch?.[1]) return; // 화상 강의 룸이 아님
  const classId = classMatch[1];

  const liveKitStatus = info.status?.toString();
  const startedAtMs = info.startedAt ? Number(info.startedAt) / 1_000_000 : Date.now();
  const startedAt = new Date(startedAtMs);

  if (event.event === 'egress_started') {
    await prisma.recording.upsert({
      where: { egressId: info.egressId },
      create: {
        egressId: info.egressId,
        classId,
        roomName,
        startedAt,
        status: RecordingStatus.STARTING,
      },
      update: {}, // 중복 emit 무시
    });
    return;
  }

  if (event.event === 'egress_updated') {
    const next = mapStatus(liveKitStatus);
    if (!next) return;
    // status가 후퇴(예: ACTIVE → STARTING)하지 않도록 SQL upsert에서 비교는 단순 update.
    // ABORTED는 admin 응급정지 라우트에서 직접 marker 남기므로 update 시 덮어쓰지 않는다.
    await prisma.recording.updateMany({
      where: {
        egressId: info.egressId,
        NOT: { status: RecordingStatus.ABORTED },
      },
      data: { status: next },
    });
    return;
  }

  if (event.event === 'egress_ended') {
    const fileResult = info.fileResults?.[0];
    const endedAtMs = info.endedAt ? Number(info.endedAt) / 1_000_000 : Date.now();
    const endedAt = new Date(endedAtMs);
    const durationMs = endedAt.getTime() - startedAt.getTime();
    // ABORTED marker가 이미 있으면 status는 보존, 메타데이터만 채움
    const existing = await prisma.recording.findUnique({
      where: { egressId: info.egressId },
      select: { id: true, status: true, retryCount: true },
    });
    const mapped = mapStatus(info.status);
    const finalStatus = existing?.status === RecordingStatus.ABORTED
      ? RecordingStatus.ABORTED
      : (mapped === RecordingStatus.COMPLETED ? RecordingStatus.COMPLETED : RecordingStatus.FAILED);

    const fileKey = fileResult?.filename ?? null;
    const fileSizeStr = fileResult?.size != null ? fileResult.size.toString() : null;

    const upserted = await prisma.recording.upsert({
      where: { egressId: info.egressId },
      create: {
        egressId: info.egressId,
        classId,
        roomName,
        startedAt,
        endedAt,
        durationMs: durationMs > 0 ? durationMs : null,
        fileKey,
        fileSize: fileSizeStr ? BigInt(fileSizeStr) : null,
        status: finalStatus,
        errorReason: info.error || null,
      },
      update: {
        endedAt,
        durationMs: durationMs > 0 ? durationMs : null,
        fileKey,
        fileSize: fileSizeStr ? BigInt(fileSizeStr) : null,
        status: finalStatus,
        errorReason: info.error || null,
      },
      select: { id: true, retryCount: true },
    });

    // Phase 2: FAILED 시 자동 retry. ABORTED(운영자 수동 정지)는 retry 안 함.
    if (finalStatus === RecordingStatus.FAILED) {
      scheduleRecordingRetry(roomName, classId, upserted.id, upserted.retryCount);
    }
    return;
  }
}

/**
 * LiveKit participant_joined / participant_left → DwellSession open/close.
 *
 * - 화상 강의 룸 (`class-{classId}`) → type=VIDEO_LECTURE
 * - 라운지 룸 (`class-{classId}-lounge`) → type=LOUNGE
 * - targetId = roomName (unique identifier, classId 대시 충돌 무관)
 * - userId = participant.identity (token route에서 session.user.id로 설정)
 *
 * 같은 type의 다른 targetId 활성 row는 join 시 모두 close (exclusive — 사용자가 동시에
 * 여러 강의/라운지에 있을 수 없음). apps/api의 dwell-session.ts와 동일 로직을 inline.
 * apps/web ↔ apps/api는 별도 런타임이라 import 공유 불가 (둘 다 같은 Postgres에 prisma로 접근).
 *
 * Socket emit (dwell:update broadcast)은 Phase 4b — webhook은 apps/web에서 실행되고
 * io 인스턴스는 apps/api 프로세스에 있어 직접 emit 불가. Phase 4b에서 redis pub/sub 또는
 * internal HTTP forwarder로 wire 예정. 현 Phase 4a 목표는 DB 정합성 (DwellSession row 정확
 * 기록)이므로 DB write가 source of truth.
 */
async function syncParticipantDwell(event: WebhookEvent): Promise<void> {
  const roomName = event.room?.name ?? '';
  const identity = event.participant?.identity ?? '';
  if (!roomName || !identity) return;

  const { classId, kind } = parseRoomName(roomName);
  if (!kind || !classId) return; // class room이 아닌 경우 (ingress, dm 등) skip

  const type: DwellType = kind === 'lounge' ? DwellType.LOUNGE : DwellType.VIDEO_LECTURE;

  // viewer 모드는 강의(VIDEO_LECTURE)에서만 의미. raw identity → userId 추출(FK 보존).
  // 같은 user가 publisher+viewer 동시 입장 시 row 2개 — metaJson.identity로 식별.
  const userId = parseUserId(identity);

  // 비-유저 참가자(녹화 egress 레코더 등)는 dwell 추적 대상 아님 → skip (user FK 위반 방지)
  const userExists = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!userExists) return;

  const mode: 'publisher' | 'viewer' = type === DwellType.VIDEO_LECTURE && isViewerIdentity(identity) ? 'viewer' : 'publisher';

  const identityFilter = type === DwellType.VIDEO_LECTURE
    ? { metaJson: { path: ['identity'], equals: identity } as Prisma.JsonFilter }
    : {};

  if (event.event === 'participant_joined') {
    // idempotent open + exclusive: 같은 type의 다른 targetId 활성 row close 후 새 row open.
    // 강의는 raw identity 단위로 row 식별 (publisher + viewer 분리).
    // viewer는 exclusive 적용 X — viewer가 join한다고 다른 room의 publisher dwell이 close되면
    // 잘못된 출입 기록이 됨 (사용자 B 강의에서 카메라 켠 채로 강의 A를 시청 가능).
    const applyExclusive = mode !== 'viewer';
    await prisma.$transaction(
      async (tx) => {
        const existing = await tx.dwellSession.findFirst({
          where: { userId, type, targetId: roomName, endedAt: null, ...identityFilter },
        });
        if (existing) return existing;
        if (applyExclusive) {
          // 같은 user 같은 type 다른 targetId 활성 publisher row 정리 (다른 강의/라운지 동시 X)
          await tx.dwellSession.updateMany({
            where: { userId, type, endedAt: null, NOT: { targetId: roomName } },
            data: { endedAt: new Date() },
          });
        }
        return tx.dwellSession.create({
          data: {
            userId,
            classId,
            type,
            targetId: roomName,
            metaJson: type === DwellType.VIDEO_LECTURE ? { mode, identity } : Prisma.JsonNull,
          },
        });
      },
      { isolationLevel: 'ReadCommitted' },
    );
    return;
  }

  // participant_left — 강의는 같은 identity 활성 row만 닫음 (publisher/viewer 분리).
  const row = await prisma.dwellSession.findFirst({
    where: { userId, type, targetId: roomName, ...identityFilter },
    orderBy: { startedAt: 'desc' },
  });
  if (!row || row.endedAt !== null) return;
  await prisma.dwellSession.update({
    where: { id: row.id },
    data: { endedAt: new Date() },
  });
}

/**
 * 음성 채널 LiveKit 이벤트 → voiceParticipant DB row + VOICE_CHANNEL DwellSession cleanup.
 *
 * 클라이언트의 명시적 leave REST는 탭 close/네트워크 끊김/모바일 백그라운드 등에서
 * 누락되어 orphan row가 남는다. LiveKit webhook이 disconnect를 감지하는 시점을 ground
 * truth로 삼아 즉시 DB를 정리한다.
 *
 * - participant_left → 해당 (channelId, userId) row 삭제 + dwell close
 * - room_finished → 채널 전체 row 삭제 + 해당 채널 모든 활성 dwell close (안전망)
 */
async function syncVoiceParticipantCleanup(event: WebhookEvent): Promise<void> {
  const roomName = event.room?.name ?? '';
  if (!roomName) return;

  const { channelId, kind } = parseRoomName(roomName);
  if (kind !== 'voice' || !channelId) return;

  if (event.event === 'participant_left') {
    const identity = event.participant?.identity ?? '';
    if (!identity) return;
    // voice 채널이 향후 viewer mode 도입 시 raw identity → user FK 위반 회피.
    const userId = parseUserId(identity);
    await prisma.voiceParticipant.deleteMany({ where: { channelId, userId } });
    const row = await prisma.dwellSession.findFirst({
      where: { userId, type: DwellType.VOICE_CHANNEL, targetId: channelId, endedAt: null },
      orderBy: { startedAt: 'desc' },
    });
    if (row) {
      await prisma.dwellSession.update({ where: { id: row.id }, data: { endedAt: new Date() } });
    }
    return;
  }

  // room_finished — 채널의 모든 row + 활성 dwell 정리.
  if (event.event === 'room_finished') {
    await prisma.voiceParticipant.deleteMany({ where: { channelId } });
    await prisma.dwellSession.updateMany({
      where: { type: DwellType.VOICE_CHANNEL, targetId: channelId, endedAt: null },
      data: { endedAt: new Date() },
    });
  }
}

/**
 * 음성 채널 LiveKit 이벤트 → channel 룸에 참여자 변동 broadcast.
 * 위 syncVoiceParticipantCleanup의 DB 정리 이후 호출되어, 관찰자가 최신 상태를 refetch.
 */
async function broadcastVoiceParticipantChanged(event: WebhookEvent): Promise<void> {
  const roomName = event.room?.name ?? '';
  if (!roomName) return;
  const { channelId, kind } = parseRoomName(roomName);
  if (kind !== 'voice' || !channelId) return;
  await emitVoiceParticipantChanged(channelId);
}

// protobuf-es는 enum을 number로 저장 (예: EGRESS_COMPLETE = 3). JSON 직렬화 시 string으로
// 노출되는 경로도 있어 number/string 양쪽 모두 매핑한다. webhookReceiver.receive()가
// fromJson로 parse하면 number로 들어오는 것이 검증됨 (session 16-26 04:50 진단).
function mapStatus(liveKitStatus: unknown): RecordingStatus | null {
  const s = String(liveKitStatus ?? '');
  switch (s) {
    case 'EGRESS_STARTING':
    case '0':  return RecordingStatus.STARTING;
    case 'EGRESS_ACTIVE':
    case '1':  return RecordingStatus.ACTIVE;
    case 'EGRESS_ENDING':
    case '2':  return RecordingStatus.ENDING;
    case 'EGRESS_COMPLETE':
    case '3':  return RecordingStatus.COMPLETED;
    case 'EGRESS_FAILED':
    case '4':  return RecordingStatus.FAILED;
    case 'EGRESS_ABORTED':
    case '5':  return RecordingStatus.ABORTED;
    default:   return null;
  }
}

function mapAction(event: string): string | null {
  switch (event) {
    case 'participant_joined':    return 'VIDEO_JOIN';
    case 'participant_left':      return 'VIDEO_LEAVE';
    case 'track_published':       return 'VIDEO_TRACK_PUBLISH';
    case 'track_unpublished':     return 'VIDEO_TRACK_UNPUBLISH';
    case 'room_started':          return 'VIDEO_ROOM_STARTED';
    case 'room_finished':         return 'VIDEO_ROOM_FINISHED';
    case 'egress_started':        return 'VIDEO_EGRESS_STARTED';
    case 'egress_ended':          return 'VIDEO_EGRESS_ENDED';
    case 'egress_updated':        return 'VIDEO_EGRESS_UPDATED';
    default:                      return null;  // ingress_*, etc.
  }
}
