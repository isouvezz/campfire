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

export async function enrollUser(userId: string, classId: string, role: 'INSTRUCTOR' | 'TA' | 'STUDENT' = 'STUDENT') {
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
  await prisma.channelMember.deleteMany({});
  await prisma.voiceParticipant.deleteMany({});
  await prisma.reaction.deleteMany({});
  await prisma.attachment.deleteMany({});
  await prisma.channelReadState.deleteMany({});
  await prisma.message.deleteMany({});
  await prisma.channel.deleteMany({});
  await prisma.attendance.deleteMany({});
  await prisma.auditLog.deleteMany({});
  await prisma.enrollment.deleteMany({});
  await prisma.class.deleteMany({});
  await prisma.user.deleteMany({});
}
