import { prisma } from '@/lib/prisma';
import { hash } from 'bcryptjs';
import { encode } from 'next-auth/jwt';

const AUTH_SECRET = process.env['AUTH_SECRET'] ?? 'test-secret';

export async function createTestUser(data: {
  email: string;
  name: string;
  password: string;
  role?: 'ADMIN' | 'USER' | 'BOT';
}) {
  const passwordHash = await hash(data.password, 10);
  return prisma.user.upsert({
    where: { email: data.email },
    update: {},
    create: {
      email: data.email,
      name: data.name,
      passwordHash,
      globalRole: data.role ?? 'USER',
    },
  });
}

export async function createTestClass(name: string) {
  return prisma.class.create({ data: { name } });
}

export async function enrollUser(userId: string, classId: string, role: 'INSTRUCTOR' | 'ASSISTANT' | 'MANAGER' | 'MENTOR' | 'STUDENT' = 'STUDENT') {
  return prisma.enrollment.upsert({
    where: { userId_classId: { userId, classId } },
    update: {},
    create: { userId, classId, role },
  });
}

export async function getAuthToken(user: { id: string; name: string; email: string; globalRole: string }) {
  return encode({
    token: { id: user.id, name: user.name, email: user.email, role: user.globalRole },
    secret: AUTH_SECRET,
    salt: 'authjs.session-token',
  });
}

export async function authHeaders(user: { id: string; name: string; email: string; globalRole: string }) {
  const token = await getAuthToken(user);
  return {
    Cookie: `authjs.session-token=${token}`,
  };
}

export async function cleanupTestData() {
  // 테스트용 데이터만 삭제 (seed 데이터 보존)
  const testUsers = await prisma.user.findMany({
    where: { email: { endsWith: '@test.com' } },
    select: { id: true },
  });
  const testUserIds = testUsers.map((u) => u.id);

  if (testUserIds.length === 0) return;

  const testEnrollments = await prisma.enrollment.findMany({
    where: { userId: { in: testUserIds } },
    select: { classId: true },
  });
  const testClassIds = [...new Set(testEnrollments.map((e) => e.classId))];

  // 테스트 클래스의 채널 관련 데이터 삭제
  if (testClassIds.length > 0) {
    const testChannels = await prisma.channel.findMany({
      where: { classId: { in: testClassIds } },
      select: { id: true },
    });
    const testChannelIds = testChannels.map((c) => c.id);

    if (testChannelIds.length > 0) {
      await prisma.channelMember.deleteMany({ where: { channelId: { in: testChannelIds } } });
      await prisma.voiceParticipant.deleteMany({ where: { channelId: { in: testChannelIds } } });
      await prisma.reaction.deleteMany({ where: { message: { channelId: { in: testChannelIds } } } });
      await prisma.attachment.deleteMany({ where: { message: { channelId: { in: testChannelIds } } } });
      await prisma.channelReadState.deleteMany({ where: { channelId: { in: testChannelIds } } });
      await prisma.message.deleteMany({ where: { channelId: { in: testChannelIds } } });
      await prisma.channel.deleteMany({ where: { id: { in: testChannelIds } } });
    }

    await prisma.attendance.deleteMany({ where: { userId: { in: testUserIds } } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: testUserIds } } });
    await prisma.enrollment.deleteMany({ where: { userId: { in: testUserIds } } });
    await prisma.class.deleteMany({ where: { id: { in: testClassIds } } });
  }

  await prisma.user.deleteMany({ where: { id: { in: testUserIds } } });
}
