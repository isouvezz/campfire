import { RoomServiceClient } from 'livekit-server-sdk';
import { env } from '@/lib/env';
import { prisma } from '@/lib/prisma';
import { getEmitter } from '@/lib/socket-emitter';
import { postLectureSystemMessage } from '@/lib/lecture-system-message';

/**
 * 강의 개폐 상태를 클래스 등록자 전원에게 실시간 푸시(소켓). 사이드바 강의 entry가 즉시 LIVE/클릭가능으로
 * 반영되도록 — 기존엔 30초 폴링만이라 열어도 최대 ~40초 비활성이던 문제 해결.
 * 등록자의 `user:${userId}` 룸으로 emit(첫 소켓 접속 시 자동 조인되는 룸이라 연결된 전원에 확실히 도달).
 * best-effort: emit 실패가 개폐 본 흐름을 깨지 않게 swallow.
 */
export async function emitLectureStatus(classId: string, open: boolean, aiSummaryEnabled: boolean): Promise<void> {
  try {
    const enrollments = await prisma.enrollment.findMany({ where: { classId }, select: { userId: true } });
    if (enrollments.length === 0) return;
    const emitter = await getEmitter();
    const payload = { classId, open, aiSummaryEnabled };
    for (const e of enrollments) {
      emitter.to(`user:${e.userId}`).emit('lecture:status', payload);
    }
  } catch (err) {
    console.error('[lecture-lifecycle] emitLectureStatus failed', { classId, err });
  }
}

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
    select: { lectureOpen: true, lectureAiEnabled: true },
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

  // 실제 true→false 전환을 원자적으로 수행 — 위 findUnique 읽기는 비권위(deleteRoom이 느려 race window가 큼).
  // 수동 close가 deleteRoom→LiveKit participant_left 다발→webhook 자동 close 동시 발사로 closeLecture가
  // 여러 번 호출돼도, lectureOpen=true 조건 updateMany는 단 1건만 count=1을 받는다.
  const { count } = await prisma.class.updateMany({
    where: { id: classId, lectureOpen: true },
    data: { lectureOpen: false, lectureOpenedAt: null, lectureOpenedById: null },
  });

  // 닫힘을 등록자 전원에 실시간 푸시(수동 close·webhook 자동 close 공통 경로). 멱등이라 무조건 emit 안전.
  await emitLectureStatus(classId, false, cls.lectureAiEnabled);
  // 강의 채팅에 "강의가 종료되었습니다" 시스템 메시지(봇) — 실제 전환을 이 호출이 수행했을 때만 1회(중복 방지).
  if (count === 1) {
    await postLectureSystemMessage(classId, 'close');
  }
}
