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

function buildFileOutputs(classId: string): EncodedFileOutput[] {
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
      filepath: `recordings/${classId}/{room_name}-{time}.mp4`,
      output: { case: 's3', value: s3 },
    }),
  ];
}

// 동시 webhook 호출(여러 사용자 카메라 동시 publish) race 방지 — 같은 room에 대해 한 번만 시작.
const inProgress = new Map<string, Promise<EgressInfo | null>>();

export async function startRoomRecordingIfNeeded(roomName: string, classId: string): Promise<EgressInfo | null> {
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

      const fileOutputs = buildFileOutputs(classId);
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
        { layout: 'grid' },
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
        },
        update: {},
      });

      console.log('[recording-egress] started', { roomName, classId, egressId: info.egressId });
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
