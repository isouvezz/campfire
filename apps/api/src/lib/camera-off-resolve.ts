import type { Server } from 'socket.io';
import { prisma } from './prisma.js';
import { notifyCameraOff } from './camera-alert-notify.js';

/**
 * off-report resolve — capture-trigger 시작 시 직전 cycle(들)의 OFF 보고를 처리.
 *
 * race-safe: off-report 즉시 알림하면 멀티디바이스(폰 ON·느린 캡쳐 / 노트북 OFF·즉시 보고)에서
 * 캡쳐 row가 아직 없어 오알림 → 대신 grace(=다음 trigger) 후 처리. 같은 (userId,jobId) Capture가
 * 있으면(=어느 디바이스든 ON) skip, 없으면 진짜 OFF로 알림 + 넛지.
 *
 * 누락 방지: 현재 emit하는 jobId만 제외하고 그 외 모든 미처리 OffReport를 처리(서버 다운으로
 * trigger 누락 시 고아 row도 다음 실행에 회수). fetch한 id는 알림 성공/실패 무관 일괄 삭제.
 */
export async function resolveOffReports(io: Server, currentJobId: string): Promise<{ alerted: number }> {
  const reports = await prisma.cameraOffReport.findMany({
    where: { jobId: { not: currentJobId } },
  });
  if (reports.length === 0) return { alerted: 0 };

  const fetchedIds = reports.map((r) => r.id);
  let alerted = 0;

  // enabled 클래스 config 일괄 조회 (recipients 포함)
  const classIds = [...new Set(reports.map((r) => r.classId))];
  const configs = await prisma.cameraAlertConfig.findMany({
    where: { classId: { in: classIds }, enabled: true },
    include: { class: { select: { name: true } } },
  });
  const configMap = new Map(configs.map((c) => [c.classId, c]));

  // 같은 (userId, jobId) Capture 존재 여부 — 있으면 ON이라 skip
  const capturePairs = await prisma.capture.findMany({
    where: { OR: reports.map((r) => ({ userId: r.userId, jobId: r.jobId })) },
    select: { userId: true, jobId: true },
  });
  const capturedSet = new Set(capturePairs.map((c) => `${c.userId}:${c.jobId}`));

  for (const r of reports) {
    const config = configMap.get(r.classId);
    if (!config) continue; // 미enabled
    if (capturedSet.has(`${r.userId}:${r.jobId}`)) continue; // 어느 디바이스든 ON
    try {
      const target = await prisma.user.findUnique({ where: { id: r.userId }, select: { name: true } });
      await notifyCameraOff({
        classId: r.classId,
        className: config.class.name,
        targetUserId: r.userId,
        targetUserName: target?.name ?? '사용자',
        recipientUserIds: config.recipientUserIds,
      });
      io.to(`user:${r.userId}`).emit('video:camera-nudge', { classId: r.classId });
      alerted++;
    } catch (err) {
      console.error(`[camera-off-resolve] notify failed user=${r.userId}:`, err);
    }
  }

  // 알림 성공/실패 무관 — fetch한 row 일괄 삭제(중복/유실 방지, fetch 이후 생성된 row는 안 건드림)
  await prisma.cameraOffReport.deleteMany({ where: { id: { in: fetchedIds } } });

  if (alerted > 0) {
    // eslint-disable-next-line no-console
    console.log(`[camera-off-resolve] processed=${reports.length} alerted=${alerted}`);
  }
  return { alerted };
}
