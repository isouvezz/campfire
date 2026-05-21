import { RoomServiceClient } from 'livekit-server-sdk';
import { prisma } from '../lib/prisma.js';
import { registerCron } from '../lib/cron-registry.js';

/**
 * 음성 채널 voiceParticipant DB row를 LiveKit ground truth와 sync.
 *
 * webhook의 participant_left에서 즉시 cleanup하는 것이 1차 메커니즘이고,
 * 이 cron은 webhook 누락/순서꼬임 fallback이다.
 *
 * 5분마다:
 *   1. voiceParticipant DB row를 channelId별로 그룹화
 *   2. 각 channelId에 대해 LiveKit `voice-{channelId}` room의 실제 participants 조회
 *   3. DB에 있으나 LiveKit에는 없는 (userId) = orphan → 삭제
 *      + 해당 row의 VOICE_CHANNEL DwellSession도 활성 상태면 close
 *
 * channelId 자체가 LiveKit에 룸이 없으면(아무도 connect 안 됨) 모든 DB row가 orphan.
 */
export async function initVoiceParticipantSyncScheduler(): Promise<void> {
  await registerCron({
    name: 'voice-participant-sync',
    expression: '*/2 * * * *',
    description: '음성 채널 voiceParticipant DB ↔ LiveKit 정합 (2분 주기)',
    fn: runSync,
  });
  // eslint-disable-next-line no-console
  console.log('[voice-participant-sync] registered every 2 min');
}

interface SyncStats {
  channels: number;
  orphansDeleted: number;
  dwellsClosed: number;
  errors: number;
}

export async function runSync(): Promise<SyncStats> {
  const stats: SyncStats = { channels: 0, orphansDeleted: 0, dwellsClosed: 0, errors: 0 };

  const apiKey = process.env['LIVEKIT_API_KEY'];
  const apiSecret = process.env['LIVEKIT_API_SECRET'];
  const url = process.env['LIVEKIT_URL'] || process.env['LIVEKIT_HOST'];
  if (!apiKey || !apiSecret || !url) {
    // eslint-disable-next-line no-console
    console.warn('[voice-participant-sync] LIVEKIT env missing — skip');
    return stats;
  }
  // RoomServiceClient는 http(s)://host:port 또는 ws(s)://host:port 모두 허용 — http로 normalize.
  const httpUrl = url.replace(/^ws/, 'http');
  const svc = new RoomServiceClient(httpUrl, apiKey, apiSecret);

  // DB row 전체를 channelId별로 그룹화
  const rows = await prisma.voiceParticipant.findMany({
    select: { channelId: true, userId: true },
  });
  const dbByChannel = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!dbByChannel.has(r.channelId)) dbByChannel.set(r.channelId, new Set());
    dbByChannel.get(r.channelId)!.add(r.userId);
  }

  for (const [channelId, dbUserIds] of dbByChannel) {
    stats.channels++;
    const roomName = `voice-${channelId}`;
    let liveIdentities: Set<string>;
    try {
      const participants = await svc.listParticipants(roomName);
      liveIdentities = new Set(participants.map((p) => p.identity));
    } catch (err) {
      // 룸이 비어 있으면 listParticipants가 throw하거나 빈 배열 반환. 빈 룸 가정으로 진행.
      // 명시적 에러 카운트로 추적.
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('room not found') || msg.includes('not found')) {
        liveIdentities = new Set();
      } else {
        stats.errors++;
        // eslint-disable-next-line no-console
        console.error(`[voice-participant-sync] listParticipants(${roomName}) failed:`, msg);
        continue;
      }
    }

    // DB에는 있는데 LiveKit에는 없는 userId = orphan
    const orphans: string[] = [];
    for (const userId of dbUserIds) {
      if (!liveIdentities.has(userId)) orphans.push(userId);
    }
    if (orphans.length === 0) continue;

    const del = await prisma.voiceParticipant.deleteMany({
      where: { channelId, userId: { in: orphans } },
    });
    stats.orphansDeleted += del.count;

    // 활성 VOICE_CHANNEL dwell도 같이 close
    const dwellResult = await prisma.dwellSession.updateMany({
      where: {
        type: 'VOICE_CHANNEL',
        targetId: channelId,
        userId: { in: orphans },
        endedAt: null,
      },
      data: { endedAt: new Date() },
    });
    stats.dwellsClosed += dwellResult.count;
  }

  if (stats.orphansDeleted > 0 || stats.errors > 0) {
    // eslint-disable-next-line no-console
    console.log(
      `[voice-participant-sync] channels=${stats.channels} orphans=${stats.orphansDeleted} dwellsClosed=${stats.dwellsClosed} errors=${stats.errors}`,
    );
  }
  return stats;
}
