import { PrismaClient, GlobalRole, ClassRole, ChannelType } from '@prisma/client';
import { hash } from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  // 테스트 유저 생성
  const passwordHash = await hash('password123', 12);

  // 관리자 1명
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

  // 강사 5명
  const instructorData = [
    { email: 'instructor1@likelion.org', name: '김강사' },
    { email: 'instructor2@likelion.org', name: '박멘토' },
    { email: 'instructor3@likelion.org', name: '이튜터' },
    { email: 'instructor4@likelion.org', name: '최코치' },
    { email: 'instructor5@likelion.org', name: '정리더' },
  ];

  const instructors = [];
  for (const data of instructorData) {
    const user = await prisma.user.upsert({
      where: { email: data.email },
      update: {},
      create: { ...data, passwordHash, globalRole: GlobalRole.USER },
    });
    instructors.push(user);
  }

  // 멤버(수강생) 10명
  const studentData = [
    { email: 'student1@likelion.org', name: '이수강' },
    { email: 'student2@likelion.org', name: '한개발' },
    { email: 'student3@likelion.org', name: '오코딩' },
    { email: 'student4@likelion.org', name: '신프론' },
    { email: 'student5@likelion.org', name: '강백엔' },
    { email: 'student6@likelion.org', name: '유디자' },
    { email: 'student7@likelion.org', name: '서풀스' },
    { email: 'student8@likelion.org', name: '임리액' },
    { email: 'student9@likelion.org', name: '조타입' },
    { email: 'student10@likelion.org', name: '배노드' },
  ];

  const students = [];
  for (const data of studentData) {
    const user = await prisma.user.upsert({
      where: { email: data.email },
      update: {},
      create: { ...data, passwordHash, globalRole: GlobalRole.USER },
    });
    students.push(user);
  }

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

  // Enrollment — 강사 전원
  for (const instructor of instructors) {
    await prisma.enrollment.upsert({
      where: { userId_classId: { userId: instructor.id, classId: frontendClass.id } },
      update: {},
      create: {
        userId: instructor.id,
        classId: frontendClass.id,
        role: ClassRole.INSTRUCTOR,
      },
    });
  }

  // Enrollment — 수강생 전원
  for (const student of students) {
    await prisma.enrollment.upsert({
      where: { userId_classId: { userId: student.id, classId: frontendClass.id } },
      update: {},
      create: {
        userId: student.id,
        classId: frontendClass.id,
        role: ClassRole.STUDENT,
      },
    });
  }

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

  // eslint-disable-next-line no-console
  console.log('Seed completed:', {
    admin: admin.email,
    instructors: instructors.map((i) => i.email),
    students: students.map((s) => s.email),
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
