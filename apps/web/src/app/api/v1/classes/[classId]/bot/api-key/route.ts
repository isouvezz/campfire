import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { randomUUID } from 'crypto';
import { hash } from 'bcryptjs';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

type Ctx = { params: Promise<{ classId: string }> };

// 봇 API 키 (재)발급 — 새 키를 생성하고 1회 반환한다. 기존 키는 즉시 무효화된다.
// 봇이 없으면 생성한다. 권한: 어드민 또는 클래스 관리 역할(강사·보조강사·매니저).
export const POST = withErrorHandler(async (_req: Request, { params }: Ctx) => {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const { classId } = await params;

  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId } } });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }

  const cls = await prisma.class.findUnique({ where: { id: classId } });
  if (!cls) return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Class not found' } }, { status: 404 });

  const apiKey = randomUUID();
  const bot = await prisma.classBot.findUnique({ where: { classId } });

  if (!bot) {
    const passwordHash = await hash(randomUUID(), 12);
    await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: `class-bot-${classId}@campfire.internal`,
          name: `${cls.name} 봇`,
          passwordHash,
          globalRole: 'BOT',
          apiKey,
        },
      });
      await tx.classBot.create({ data: { classId, userId: user.id } });
    });
  } else {
    await prisma.user.update({ where: { id: bot.userId }, data: { apiKey } });
  }

  // 키는 이 응답에서만 평문으로 노출된다. 이후 조회 API는 존재 여부만 반환.
  return NextResponse.json({ data: { apiKey } });
});
