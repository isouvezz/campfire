import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isManagementRole } from '@campfire/shared';

// 관리 권한(어드민 또는 클래스 관리 역할) 확인. 통과면 null, 아니면 에러 응답을 반환.
export async function requireManager(classId: string): Promise<NextResponse | null> {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  if (session.user.role === 'ADMIN') return null;
  const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId } } });
  if (!enrollment || !isManagementRole(enrollment.role)) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
  }
  return null;
}

// 해당 클래스에 속한 WebhookBot 조회. 없으면 null.
export async function findClassWebhookBot(classId: string, botId: string) {
  return prisma.webhookBot.findFirst({ where: { id: botId, classId }, include: { user: true } });
}
