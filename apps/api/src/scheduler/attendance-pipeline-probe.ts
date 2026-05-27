import { RoomServiceClient } from 'livekit-server-sdk';
import { prisma } from '../lib/prisma.js';
import { registerCron } from '../lib/cron-registry.js';
import { attendancePipelineStalledGauge } from '../lib/metrics.js';

/** grace 기본 3분 — webhook 지연·방금 입장 오탐 방지. */
export const GRACE_MS = 3 * 60 * 1000;

export interface ProbeRoom {
  roomName: string;          // 'class-{classId}'
  classId: string;
  participants: { identity: string; joinedAtMs: number }[];
}

/**
 * "룸에 grace 넘긴 비-egress 참가자가 있는데 그 룸 open VIDEO_LECTURE dwell이 0" = stalled.
 * webhook 내부 로직(parseUserId·viewer/publisher 등)을 복제하지 않는 거친 불변식 — 전면 사망 감지.
 */
export function computeStalledRooms(
  rooms: ProbeRoom[],
  openDwellRoomNames: Set<string>,
  nowMs: number,
  graceMs: number,
): { roomName: string; classId: string }[] {
  const stalled: { roomName: string; classId: string }[] = [];
  for (const r of rooms) {
    const graceParticipants = r.participants.filter(
      (p) => !p.identity.startsWith('EG_') && nowMs - p.joinedAtMs > graceMs,
    );
    if (graceParticipants.length >= 1 && !openDwellRoomNames.has(r.roomName)) {
      stalled.push({ roomName: r.roomName, classId: r.classId });
    }
  }
  return stalled;
}

const ROOM_PREFIX = 'class-';

interface ProbeStats { skipped?: boolean; rooms: number; stalled: number; errors: number; }

/** voice-participant-sync와 동일하게 LIVEKIT env로 RoomServiceClient 구성. */
export async function runProbe(): Promise<ProbeStats> {
  const apiKey = process.env['LIVEKIT_API_KEY'];
  const apiSecret = process.env['LIVEKIT_API_SECRET'];
  const url = process.env['LIVEKIT_URL'] || process.env['LIVEKIT_HOST'];
  if (!apiKey || !apiSecret || !url) {
    // eslint-disable-next-line no-console
    console.warn('[attendance-probe] LIVEKIT env missing — skip');
    return { skipped: true, rooms: 0, stalled: 0, errors: 0 };
  }
  const svc = new RoomServiceClient(url.replace(/^ws/, 'http'), apiKey, apiSecret);

  // listRooms 등 후속 호출이 throw하면 끝부분 reset에 도달 못 해 직전 stalled 시계열이
  // 남는다 → LiveKit 일시 장애 후 false-positive 알림. 상단에서 먼저 비운다.
  attendancePipelineStalledGauge.reset();

  let errors = 0;
  let allRooms: Awaited<ReturnType<typeof svc.listRooms>>;
  try {
    allRooms = await svc.listRooms();
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[attendance-probe] listRooms failed:', err instanceof Error ? err.message : String(err));
    return { rooms: 0, stalled: 0, errors: 1 };
  }
  const classRooms = allRooms.filter((r) => r.name.startsWith(ROOM_PREFIX));

  const rooms: ProbeRoom[] = [];
  for (const r of classRooms) {
    let participants: ProbeRoom['participants'] = [];
    try {
      const ps = await svc.listParticipants(r.name);
      participants = ps.map((p) => ({ identity: p.identity, joinedAtMs: Number(p.joinedAt ?? 0) * 1000 }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('room not found') && !msg.includes('not found')) {
        errors++;
        // eslint-disable-next-line no-console
        console.error(`[attendance-probe] listParticipants(${r.name}) failed:`, msg);
      }
      // room not found → 빈 룸 취급(participants=[])
    }
    rooms.push({ roomName: r.name, classId: r.name.slice(ROOM_PREFIX.length), participants });
  }

  const openDwell = await prisma.dwellSession.findMany({
    where: { type: 'VIDEO_LECTURE', endedAt: null },
    select: { targetId: true },
  });
  const openDwellRoomNames = new Set(
    openDwell.map((d) => d.targetId).filter((t): t is string => t !== null),
  );

  const stalled = computeStalledRooms(rooms, openDwellRoomNames, Date.now(), GRACE_MS);

  for (const s of stalled) attendancePipelineStalledGauge.set({ class_id: s.classId }, 1);

  if (stalled.length > 0 || errors > 0) {
    // eslint-disable-next-line no-console
    console.log(`[attendance-probe] rooms=${rooms.length} stalled=${stalled.length} errors=${errors}`);
  }
  return { rooms: rooms.length, stalled: stalled.length, errors };
}

export async function initAttendancePipelineProbe(): Promise<void> {
  await registerCron({
    name: 'attendance-pipeline-probe',
    expression: '*/5 * * * *',
    description: '출석 파이프라인 사망 감지 — 참가자 있으나 출석 dwell 0인 강의 룸 (5분)',
    fn: runProbe,
  });
  // eslint-disable-next-line no-console
  console.log('[attendance-probe] registered every 5 min');
}
