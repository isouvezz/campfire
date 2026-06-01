import { RoomServiceClient } from 'livekit-server-sdk';
import { env } from '@/lib/env';
import { prisma } from '@/lib/prisma';

/**
 * 강의 닫기 — 멱등.
 * 1) 이미 닫혀 있으면 no-op (명시적 close와 last-leave 자동 close 경합 안전).
 * 2) LiveKit room 삭제 → 전원 연결 종료 + RoomComposite egress 자동 종료.
 * 3) Class.lectureOpen=false.
 *
 * roomName = `class-${classId}`.
 */
export async function closeLecture(classId: string): Promise<void> {
  const cls = await prisma.class.findUnique({
    where: { id: classId },
    select: { lectureOpen: true },
  });
  if (!cls?.lectureOpen) return; // 멱등

  try {
    const rs = new RoomServiceClient(
      env.livekit.host ?? 'http://livekit:7880',
      env.livekit.apiKey(),
      env.livekit.apiSecret(),
    );
    await rs.deleteRoom(`class-${classId}`);
  } catch (err) {
    // 룸이 이미 없으면(room not found) 무시 — 상태만 닫으면 됨.
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes('not found')) {
      console.error('[lecture-lifecycle] deleteRoom failed', { classId, err });
    }
  }

  await prisma.class.update({
    where: { id: classId },
    data: { lectureOpen: false, lectureOpenedAt: null, lectureOpenedById: null },
  });
}
