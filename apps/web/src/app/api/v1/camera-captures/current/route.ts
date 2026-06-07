/**
 * 현재(KST) 캡쳐 슬롯 조회 — 재연결/페이지 진입 catch-up용.
 *
 * 서버 트리거(socket broadcast)는 fire-and-forget이라 api 재시작·일시 끊김으로 트리거를 놓치면
 * 그 10분 슬롯이 통째로 누락됐다. 클라가 (재)연결 시 이 엔드포인트로 현재 슬롯 jobId와 활성 여부를
 * 받아, 아직 안 찍었고 카메라가 켜져 있으면 캡쳐를 보강한다(카메라 OFF 보고는 하지 않음 — 권위 있는
 * 출석 판정은 실제 트리거 시점에만).
 */
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isCaptureActiveNow, type CaptureScheduleRule, type CaptureExclusion } from '@campfire/shared';

const SAFE_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export async function GET(req: NextRequest): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const classId = req.nextUrl.searchParams.get('classId') ?? '';
  if (!SAFE_SEGMENT.test(classId)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'invalid classId' } }, { status: 400 });
  }

  // 현재 슬롯 jobId — 트리거와 동일 형식(`cap-YYYYMMDDHHMM`, KST). 분을 10분 단위로 내림.
  const now = new Date();
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  kst.setUTCMinutes(Math.floor(kst.getUTCMinutes() / 10) * 10, 0, 0);
  const jobId = `cap-${kst.toISOString().slice(0, 16).replace(/[-T:]/g, '')}`;
  const kstHour = kst.getUTCHours();

  // 활성 = 등록됨 + 클래스 캡쳐 ON + 현재 스케줄 창 + 트리거 cron 시간대(06~23시) 안.
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { userId: true },
  });
  let active = false;
  if (enrollment && kstHour >= 6 && kstHour <= 23) {
    const cls = await prisma.class.findUnique({
      where: { id: classId },
      select: {
        cameraCaptureEnabled: true,
        cameraCaptureSchedule: true,
        cameraCaptureExcludeHolidays: true,
        cameraCaptureManualHolidays: true,
      },
    });
    active = !!cls?.cameraCaptureEnabled && isCaptureActiveNow(
      (cls?.cameraCaptureSchedule ?? []) as unknown as CaptureScheduleRule[],
      !!cls?.cameraCaptureExcludeHolidays,
      (cls?.cameraCaptureManualHolidays ?? []) as unknown as (string | CaptureExclusion)[],
      now,
    );
  }

  return NextResponse.json({ data: { jobId, active } });
}
