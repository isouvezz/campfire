/**
 * 화상 강의 녹화 (RoomComposite egress) 시작 헬퍼.
 *
 * 이전엔 createRoom 시점에 RoomCompositeEgressRequest를 등록해 LiveKit이 자동 시작.
 * 그러나 첫 publisher가 없는 상태에서 egress가 시작되면 LiveKit egress template이
 * timeout 안에 ready 신호를 못 보내 "Start signal not received"로 실패 빈번.
 *
 * 변경: webhook의 track_published(Camera) 이벤트에서 본 함수를 호출 → publisher가
 * 확실히 있는 상태에서 시작 → 실패 원천 차단.
 *
 * Auto retry는 webhook의 EGRESS_FAILED 핸들러에서 본 함수를 재호출 (Phase 2).
 */
import { EgressClient, EncodedFileOutput, EncodedFileType, S3Upload, type EgressInfo } from 'livekit-server-sdk';
import { env } from '@/lib/env';
import { prisma } from '@/lib/prisma';
import { RecordingStatus, RecordingTrigger } from '@prisma/client';

/** 녹화 mp4 파일 경로 템플릿. aiEnabled=false면 -nonai 접미사로 AI 요약 제외 표시. */
export function buildRecordingFilepath(classId: string, aiEnabled: boolean): string {
  const suffix = aiEnabled ? '' : '-nonai';
  return `recordings/${classId}/{room_name}-{time}${suffix}.mp4`;
}

function buildFileOutputs(classId: string, aiEnabled: boolean): EncodedFileOutput[] {
  if (!env.oci.namespace || !env.oci.accessKey || !env.oci.secretKey) {
    return [];
  }
  const s3 = new S3Upload({
    accessKey: env.oci.accessKey,
    secret: env.oci.secretKey,
    region: env.oci.region,
    endpoint: `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`,
    bucket: env.oci.bucket,
    forcePathStyle: true,
  });
  return [
    new EncodedFileOutput({
      fileType: EncodedFileType.MP4,
      filepath: buildRecordingFilepath(classId, aiEnabled),
      output: { case: 's3', value: s3 },
    }),
  ];
}

// 동시 webhook 호출(여러 사용자 카메라 동시 publish) race 방지 — 같은 room에 대해 한 번만 시작.
const inProgress = new Map<string, Promise<EgressInfo | null>>();

export interface StartOptions {
  /** Phase 2 retry: 이전 시도 횟수 (새 row의 retryCount에 +1되어 저장됨) */
  retryCount?: number;
  /** Phase 2 retry: 직전 실패한 Recording.id (새 row의 parentRecordingId에 저장) */
  parentRecordingId?: string;
  /** 강의 AI 요약 활성화 여부 — false면 파일명 -nonai + Recording.aiSummaryEnabled=false */
  aiEnabled?: boolean;
}

export async function startRoomRecordingIfNeeded(
  roomName: string,
  classId: string,
  options: StartOptions = {},
): Promise<EgressInfo | null> {
  const existing = inProgress.get(roomName);
  if (existing) return existing;

  const promise = (async (): Promise<EgressInfo | null> => {
    try {
      // 이미 STARTING/ACTIVE/ENDING egress가 있으면 skip
      const active = await prisma.recording.findFirst({
        where: {
          roomName,
          status: { in: [RecordingStatus.STARTING, RecordingStatus.ACTIVE, RecordingStatus.ENDING] },
        },
        select: { id: true },
      });
      if (active) return null;

      const aiEnabled = options.aiEnabled ?? true;
      const fileOutputs = buildFileOutputs(classId, aiEnabled);
      if (fileOutputs.length === 0) {
        console.warn('[recording-egress] OCI not configured — skip egress', { roomName });
        return null;
      }

      const apiKey = env.livekit.apiKey();
      const apiSecret = env.livekit.apiSecret();
      const livekitHost = env.livekit.host ?? 'http://livekit:7880';
      const client = new EgressClient(livekitHost, apiKey, apiSecret);

      const fileOutput = fileOutputs[0];
      if (!fileOutput) return null;
      const info = await client.startRoomCompositeEgress(
        roomName,
        { file: fileOutput },
        // 포커스만 — 활성 화자(또는 화면공유)만 풀프레임으로 합성, 다른 참가자 썸네일 없음
        // (LiveKit 기본 egress 템플릿 single-speaker). 이전엔 'speaker'(발화자+썸네일).
        { layout: 'single-speaker' },
      );

      // egress_started webhook이 곧 도착해 Recording row를 만들 것이나, race로 누락 방지 위해 미리 marker.
      await prisma.recording.upsert({
        where: { egressId: info.egressId },
        create: {
          egressId: info.egressId,
          classId,
          roomName,
          startedAt: new Date(),
          status: RecordingStatus.STARTING,
          triggeredBy: RecordingTrigger.AUTO,
          retryCount: options.retryCount ?? 0,
          parentRecordingId: options.parentRecordingId ?? null,
          aiSummaryEnabled: aiEnabled,
        },
        update: {},
      });

      console.log('[recording-egress] started', { roomName, classId, egressId: info.egressId, retryCount: options.retryCount ?? 0 });
      return info;
    } catch (err) {
      console.error('[recording-egress] start failed', { roomName, classId, err });
      return null;
    } finally {
      inProgress.delete(roomName);
    }
  })();

  inProgress.set(roomName, promise);
  return promise;
}

/**
 * Phase 2: 실패한 녹화에 대해 backoff 후 자동 재시도.
 * - retryCount 0→1: 5초 후, 1→2: 30초 후, 2→3: 2분 후
 * - 3 이상이면 retry 안 함 (Phase 3에서 운영자 알림)
 * - 룸이 이미 닫혀 있으면(LiveKit listRooms 빈 결과) retry 안 함
 * - setTimeout 사용 — 프로세스 재시작 시 timer 손실(허용 가능)
 */
const RETRY_BACKOFF_MS = [5_000, 30_000, 120_000];

export function scheduleRecordingRetry(
  roomName: string,
  classId: string,
  failedRecordingId: string,
  currentRetryCount: number,
): boolean {
  if (currentRetryCount >= RETRY_BACKOFF_MS.length) {
    console.warn('[recording-egress] retry exhausted', { roomName, classId, retryCount: currentRetryCount });
    return false;
  }
  const delay = RETRY_BACKOFF_MS[currentRetryCount] ?? 0;
  const nextCount = currentRetryCount + 1;
  console.log('[recording-egress] schedule retry', { roomName, classId, delay, nextCount });

  setTimeout(async () => {
    try {
      // 룸이 아직 살아있는지 LiveKit에 확인. 없으면 retry 의미 X (강의 끝남).
      const apiKey = env.livekit.apiKey();
      const apiSecret = env.livekit.apiSecret();
      const livekitHost = env.livekit.host ?? 'http://livekit:7880';
      const { RoomServiceClient } = await import('livekit-server-sdk');
      const rs = new RoomServiceClient(livekitHost, apiKey, apiSecret);
      const rooms = await rs.listRooms([roomName]);
      if (rooms.length === 0) {
        console.warn('[recording-egress] room closed before retry — abort', { roomName, classId });
        return;
      }
      await startRoomRecordingIfNeeded(roomName, classId, {
        retryCount: nextCount,
        parentRecordingId: failedRecordingId,
      });
    } catch (err) {
      console.error('[recording-egress] retry execution failed', { roomName, classId, err });
    }
  }, delay).unref?.();

  return true;
}
