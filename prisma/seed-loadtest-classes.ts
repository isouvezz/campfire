/**
 * 부하 테스트용 클래스 + enrollment seed.
 *
 * 목적: 운영자가 https://<host>/c/loadtest-1/video ~ /c/loadtest-N/video 로
 *       부하 테스트 중인 룸을 시각 확인할 수 있도록 클래스/멤버십을 사전 등록.
 *
 * LiveKit 룸 이름 규칙: roomName = `class-${classId}` (apps/web/src/app/api/livekit/token/route.ts)
 * → 부하 generator는 `--room class-loadtest-1` 식으로 connect.
 *
 * 사용법:
 *   cd /Users/likelion/Desktop/campfire (또는 운영 서버)
 *   OPERATOR_EMAIL=axp12@likelion.net N_ROOMS=10 pnpm tsx prisma/seed-loadtest-classes.ts
 *
 * 환경변수:
 *   OPERATOR_EMAIL — 매니저 권한으로 enrollment 추가할 운영자 계정 (필수)
 *   N_ROOMS        — 생성할 클래스 수 (기본 10)
 *   PURGE          — 'true'면 기존 loadtest-* 클래스 삭제 후 재생성
 *
 * 안전:
 *   - 클래스 id는 'loadtest-1' ~ 'loadtest-N'으로 명시 (uuid 아님). 운영 데이터와 식별 분리.
 *   - 멱등: upsert + skipDuplicates 사용. 여러 번 실행해도 안전.
 */
import { PrismaClient, ClassRole } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const operatorEmail = process.env.OPERATOR_EMAIL;
  if (!operatorEmail) {
    throw new Error('OPERATOR_EMAIL 환경변수 필수. 예: OPERATOR_EMAIL=axp12@likelion.net');
  }

  const nRooms = parseInt(process.env.N_ROOMS ?? '10', 10);
  if (!Number.isFinite(nRooms) || nRooms < 1 || nRooms > 50) {
    throw new Error(`N_ROOMS는 1..50 정수 (got: ${process.env.N_ROOMS})`);
  }

  const operator = await prisma.user.findUnique({ where: { email: operatorEmail } });
  if (!operator) {
    throw new Error(`운영자 계정 없음: ${operatorEmail} — User 테이블 확인 필요`);
  }
  console.log(`[seed-loadtest] operator: ${operator.email} (${operator.id})`);

  if (process.env.PURGE === 'true') {
    const existing = await prisma.class.findMany({
      where: { id: { startsWith: 'loadtest-' } },
      select: { id: true },
    });
    if (existing.length > 0) {
      console.log(`[seed-loadtest] PURGE: 기존 loadtest-* 클래스 ${existing.length}개 삭제`);
      const ids = existing.map((c) => c.id);
      await prisma.enrollment.deleteMany({ where: { classId: { in: ids } } });
      await prisma.class.deleteMany({ where: { id: { in: ids } } });
    }
  }

  for (let i = 1; i <= nRooms; i += 1) {
    const classId = `loadtest-${i}`;
    await prisma.class.upsert({
      where: { id: classId },
      update: { name: `부하테스트 룸 ${i}` },
      create: {
        id: classId,
        name: `부하테스트 룸 ${i}`,
        description: '부하 테스트 전용 — lk perf load-test 봇 투입 대상',
      },
    });

    await prisma.enrollment.upsert({
      where: { userId_classId: { userId: operator.id, classId } },
      update: { role: ClassRole.MANAGER },
      create: {
        userId: operator.id,
        classId,
        role: ClassRole.MANAGER,
      },
    });

    console.log(`[seed-loadtest] ✓ class=${classId} enrollment(${operator.email}, MANAGER)`);
  }

  console.log('');
  console.log(`[seed-loadtest] 완료. ${nRooms}개 클래스 + ${nRooms}개 enrollment.`);
  console.log('[seed-loadtest] 시각 확인 URL:');
  for (let i = 1; i <= nRooms; i += 1) {
    console.log(`  https://152.70.246.166/c/loadtest-${i}/video`);
  }
}

main()
  .catch((err) => {
    console.error('[seed-loadtest] FAILED', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
