/**
 * Bulk seed cleanup — seed-bulk.ts 가 만든 데이터만 ID prefix 매칭으로 삭제.
 *
 * 절대 기존 (`cls-frontend-7`, `student@likelion.org` 등) 데이터는 건드리지 않는다.
 *
 * Usage:
 *   pnpm tsx prisma/seed-bulk-cleanup.ts --dry-run
 *   SEED_BULK_CONFIRM=yes-production pnpm tsx prisma/seed-bulk-cleanup.ts
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const CLASS_IDS = ['cls-backend-5', 'cls-data-3', 'cls-ai-2', 'cls-ux-1'];
const USER_ID_PREFIXES = ['usr-bulk-stu-', 'usr-bulk-ins-', 'usr-bulk-ta1-', 'usr-bulk-ta2-'];
const USER_EMAIL_PATTERNS = ['student-bulk-', 'instructor-bk5', 'instructor-da3', 'instructor-ai2', 'instructor-ux1', 'ta1-bk5', 'ta1-da3', 'ta1-ai2', 'ta1-ux1', 'ta2-bk5', 'ta2-da3', 'ta2-ai2', 'ta2-ux1'];

function parseArgs() {
  const argv = process.argv.slice(2);
  return { dryRun: argv.includes('--dry-run') };
}

function assertConfirm(dryRun: boolean) {
  if (dryRun) return;
  if (process.env.SEED_BULK_CONFIRM !== 'yes-production') {
    throw new Error('안전 가드: SEED_BULK_CONFIRM=yes-production 필요. (또는 --dry-run)');
  }
}

async function main() {
  const args = parseArgs();
  assertConfirm(args.dryRun);

  // eslint-disable-next-line no-console
  const log = (...a: unknown[]) => console.log(...a);
  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  log(args.dryRun ? '🔍 DRY RUN — DB 변경 없음' : '🗑  실제 삭제 모드');
  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

  // 사용자 ID 모으기
  const userIdsByPrefix: string[] = [];
  for (const prefix of USER_ID_PREFIXES) {
    const list = await prisma.user.findMany({
      where: { id: { startsWith: prefix } },
      select: { id: true },
    });
    userIdsByPrefix.push(...list.map((u) => u.id));
  }
  // 이메일 패턴으로도 추가 매칭 (id가 다른 케이스 대비)
  const userIdsByEmail = new Set<string>();
  for (const pat of USER_EMAIL_PATTERNS) {
    const list = await prisma.user.findMany({
      where: { email: { startsWith: pat } },
      select: { id: true },
    });
    list.forEach((u) => userIdsByEmail.add(u.id));
  }
  const userIds = Array.from(new Set([...userIdsByPrefix, ...userIdsByEmail]));

  // 채널 ID
  const channels = await prisma.channel.findMany({
    where: { classId: { in: CLASS_IDS } },
    select: { id: true },
  });
  const channelIds = channels.map((c) => c.id);

  // 카운트
  const counts = {
    messages: await prisma.message.count({ where: { channelId: { in: channelIds } } }),
    reactions: await prisma.reaction.count({ where: { message: { channelId: { in: channelIds } } } }),
    enrollments: await prisma.enrollment.count({ where: { classId: { in: CLASS_IDS } } }),
    channelMembers: await prisma.channelMember.count({ where: { channelId: { in: channelIds } } }),
    voiceParticipants: await prisma.voiceParticipant.count({ where: { channelId: { in: channelIds } } }),
    readStates: await prisma.channelReadState.count({ where: { channelId: { in: channelIds } } }),
    channels: channelIds.length,
    classes: CLASS_IDS.length,
    users: userIds.length,
  };

  log('🔢 삭제 예정 카운트:', counts);

  if (args.dryRun) {
    log('[dry-run] 종료');
    return;
  }

  // 삭제 순서: 외래키 의존성 역순
  log('1) reactions 삭제...');
  await prisma.reaction.deleteMany({ where: { message: { channelId: { in: channelIds } } } });

  log('2) messages 삭제...');
  await prisma.message.deleteMany({ where: { channelId: { in: channelIds } } });

  log('3) channelReadStates 삭제...');
  await prisma.channelReadState.deleteMany({ where: { channelId: { in: channelIds } } });

  log('4) voiceParticipants 삭제...');
  await prisma.voiceParticipant.deleteMany({ where: { channelId: { in: channelIds } } });

  log('5) channelMembers 삭제...');
  await prisma.channelMember.deleteMany({ where: { channelId: { in: channelIds } } });

  log('6) channels 삭제...');
  await prisma.channel.deleteMany({ where: { classId: { in: CLASS_IDS } } });

  log('7) enrollments 삭제...');
  await prisma.enrollment.deleteMany({ where: { classId: { in: CLASS_IDS } } });

  log('8) attendance 삭제...');
  await prisma.attendance.deleteMany({ where: { classId: { in: CLASS_IDS } } });

  log('9) classes 삭제...');
  await prisma.class.deleteMany({ where: { id: { in: CLASS_IDS } } });

  log('10) users 삭제...');
  // 다른 클래스에도 enrollment가 있을 수 있는 사용자는 제외 (안전)
  const safeUserIds: string[] = [];
  for (const uid of userIds) {
    const stillEnrolled = await prisma.enrollment.count({ where: { userId: uid } });
    if (stillEnrolled === 0) safeUserIds.push(uid);
  }
  if (safeUserIds.length > 0) {
    // 메시지/리액션 등 잔존 FK 제거
    await prisma.reaction.deleteMany({ where: { userId: { in: safeUserIds } } });
    await prisma.message.deleteMany({ where: { userId: { in: safeUserIds } } });
    await prisma.channelReadState.deleteMany({ where: { userId: { in: safeUserIds } } });
    await prisma.voiceParticipant.deleteMany({ where: { userId: { in: safeUserIds } } });
    await prisma.channelMember.deleteMany({ where: { userId: { in: safeUserIds } } });
    await prisma.attendance.deleteMany({ where: { userId: { in: safeUserIds } } });
    await prisma.user.deleteMany({ where: { id: { in: safeUserIds } } });
  }
  log(`  → 사용자 ${safeUserIds.length}명 삭제 (잔여 enrollment 있는 사용자는 보존)`);

  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  log('✓ cleanup 완료');
}

main()
  .catch((e) => {
    // eslint-disable-next-line no-console
    console.error('❌ cleanup 실패:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
