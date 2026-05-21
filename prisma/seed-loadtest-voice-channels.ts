/**
 * 부하 테스트용 음성채널 seed.
 * - Channel 모델에 type=VOICE로 voice-loadtest-1 ~ voice-loadtest-N 생성
 * - classId는 기존 loadtest-1 클래스(seed-loadtest-classes.ts로 생성)에 묶음
 * - 운영자(OPERATOR_EMAIL)을 ChannelMember로 등록
 */
import { PrismaClient, ChannelType } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const operatorEmail = process.env.OPERATOR_EMAIL;
  if (!operatorEmail) throw new Error('OPERATOR_EMAIL 필수 (예: axp12@likelion.net)');

  const n = parseInt(process.env.N_VOICE ?? '5', 10);
  if (!Number.isFinite(n) || n < 1 || n > 20) throw new Error(`N_VOICE 1..20 (got: ${process.env.N_VOICE})`);

  const operator = await prisma.user.findUnique({ where: { email: operatorEmail } });
  if (!operator) throw new Error(`운영자 계정 없음: ${operatorEmail}`);

  const parentClassId = 'loadtest-1';
  const parentClass = await prisma.class.findUnique({ where: { id: parentClassId } });
  if (!parentClass) throw new Error(`상위 클래스 ${parentClassId} 없음. seed-loadtest-classes.ts 먼저 실행`);

  for (let i = 1; i <= n; i += 1) {
    const channelId = `voice-loadtest-${i}`;
    await prisma.channel.upsert({
      where: { id: channelId },
      update: { name: `부하테스트 음성 ${i}`, type: ChannelType.VOICE, classId: parentClassId },
      create: { id: channelId, name: `부하테스트 음성 ${i}`, type: ChannelType.VOICE, classId: parentClassId },
    });
    await prisma.channelMember.upsert({
      where: { channelId_userId: { channelId, userId: operator.id } },
      update: {},
      create: { channelId, userId: operator.id },
    });
    console.log(`[seed-loadtest-voice-channels] ✓ ${channelId}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
