import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { canUseLoungePowerTools } from '@campfire/shared';

type Params = { params: Promise<{ classId: string; messageId: string }> };

export async function DELETE(_req: NextRequest, { params }: Params) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId, messageId } = await params;
  const userId = session.user.id as string;
  const isAdmin = (session.user as { id: string; role?: string }).role === 'ADMIN';

  const message = await prisma.loungeMessage.findUnique({ where: { id: messageId } });
  if (!message || message.classId !== classId) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: '메시지를 찾을 수 없습니다' } }, { status: 404 });
  }

  const isOwner = message.userId === userId;
  let hasPowerRole = false;
  if (!isAdmin && !isOwner) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId, classId } },
    });
    hasPowerRole = enrollment != null && canUseLoungePowerTools(enrollment.role);
  }

  if (!isOwner && !isAdmin && !hasPowerRole) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '삭제 권한이 없습니다' } }, { status: 403 });
  }

  await prisma.loungeMessage.update({
    where: { id: messageId },
    data: { deletedAt: new Date() },
  });

  // C2: AuditLog when deleter is NOT the message author (power-role delete)
  if (!isOwner) {
    await logAudit({
      userId,
      action: 'LOUNGE_CHAT_DELETE_OTHER',
      target: messageId,
      details: {
        targetUserId: message.userId,
        messageId,
        classId,
      },
    });
  }

  return NextResponse.json({ data: { ok: true } });
}
