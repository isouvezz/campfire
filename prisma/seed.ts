import { PrismaClient, GlobalRole, ClassRole, ChannelType } from '@prisma/client';
import { hash } from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  // 테스트 유저 생성
  const passwordHash = await hash('password123', 12);

  const admin = await prisma.user.upsert({
    where: { email: 'admin@likelion.org' },
    update: {},
    create: {
      email: 'admin@likelion.org',
      name: '관리자',
      passwordHash,
      globalRole: GlobalRole.ADMIN,
    },
  });

  const instructor = await prisma.user.upsert({
    where: { email: 'instructor@likelion.org' },
    update: {},
    create: {
      email: 'instructor@likelion.org',
      name: '김강사',
      passwordHash,
      globalRole: GlobalRole.USER,
    },
  });

  const student = await prisma.user.upsert({
    where: { email: 'student@likelion.org' },
    update: {},
    create: {
      email: 'student@likelion.org',
      name: '이수강',
      passwordHash,
      globalRole: GlobalRole.USER,
    },
  });

  // 봇 계정
  const notificationBot = await prisma.user.upsert({
    where: { email: 'bot-notification@campfire.internal' },
    update: {},
    create: {
      email: 'bot-notification@campfire.internal',
      name: '알림봇',
      passwordHash: 'bot-no-login',
      globalRole: GlobalRole.BOT,
      apiKey: 'bot-api-key-notification-v1',
    },
  });

  // 클래스 생성
  const frontendClass = await prisma.class.upsert({
    where: { id: 'cls-frontend-7' },
    update: {},
    create: {
      id: 'cls-frontend-7',
      name: 'Frontend 부트캠프 7기',
      description: '프론트엔드 개발 부트캠프 7기 과정입니다.',
    },
  });

  // Enrollment
  await prisma.enrollment.upsert({
    where: { userId_classId: { userId: instructor.id, classId: frontendClass.id } },
    update: {},
    create: {
      userId: instructor.id,
      classId: frontendClass.id,
      role: ClassRole.INSTRUCTOR,
    },
  });

  await prisma.enrollment.upsert({
    where: { userId_classId: { userId: student.id, classId: frontendClass.id } },
    update: {},
    create: {
      userId: student.id,
      classId: frontendClass.id,
      role: ClassRole.STUDENT,
    },
  });

  // 기본 채널 생성
  const channels = [
    { id: 'ch-general', name: '일반', type: ChannelType.TEXT },
    { id: 'ch-announce', name: '공지', type: ChannelType.ANNOUNCEMENT },
    { id: 'ch-questions', name: '질문', type: ChannelType.TEXT },
  ];

  for (const ch of channels) {
    await prisma.channel.upsert({
      where: { id: ch.id },
      update: {},
      create: {
        id: ch.id,
        classId: frontendClass.id,
        name: ch.name,
        type: ch.type,
      },
    });
  }

  // 기본 시스템 설정 (1차 wire-up 5개 키 + 기존 livekit.maxParticipants)
  const defaultSettings: Array<{ key: string; value: unknown }> = [
    { key: 'site.maxUploadSize', value: '25' },
    { key: 'site.allowedFileTypes', value: '' },
    { key: 'site.maxMessageLength', value: '2000' },
    { key: 'recording.enabled', value: 'true' },
    { key: 'auth.maxLoginAttempts', value: '5' },
    { key: 'livekit.maxParticipants', value: '300' },
  ];
  for (const s of defaultSettings) {
    await prisma.systemSetting.upsert({
      where: { key: s.key },
      update: {},
      create: { key: s.key, value: s.value as never },
    });
  }

  // eslint-disable-next-line no-console
  console.log('Seed completed:', { admin: admin.email, instructor: instructor.email, student: student.email });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
