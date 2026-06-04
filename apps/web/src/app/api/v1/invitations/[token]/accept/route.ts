import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isInvitationUsable } from '@/lib/invite-token';
import { hashPassword } from '@/lib/auth-password';
import { issueSessionCookie } from '@/lib/session-cookie';

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await prisma.classInvitation.findUnique({ where: { token } });
  if (!inv) return NextResponse.json({ error: { code: 'NOT_FOUND', message: '유효하지 않은 초대입니다' } }, { status: 404 });
  if (!isInvitationUsable(inv)) return NextResponse.json({ error: { code: 'GONE', message: '만료되었거나 비활성화된 초대입니다' } }, { status: 410 });

  const session = await auth();
  if (session?.user) {
    const existing = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId: inv.classId } } });
    if (!existing) {
      await prisma.enrollment.create({ data: { userId: session.user.id, classId: inv.classId, role: inv.role } });
      await prisma.classInvitation.update({ where: { id: inv.id }, data: { usedCount: { increment: 1 } } });
    }
    return NextResponse.json({ data: { classId: inv.classId, alreadyMember: !!existing } });
  }

  const b = (await req.json().catch(() => ({}))) as { name?: unknown; email?: unknown; password?: unknown; termsAgreed?: unknown };
  if (
    typeof b.name !== 'string' || typeof b.email !== 'string' || typeof b.password !== 'string' ||
    b.name.trim().length === 0 || b.name.length > 30 || b.password.length < 8 || !b.email.includes('@')
  ) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: '로그인하거나 이름·이메일·비밀번호(8자+)를 입력하세요' } }, { status: 401 });
  }
  if (b.termsAgreed !== true) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '약관 동의 필요' } }, { status: 400 });
  }
  const email = b.email.trim().toLowerCase();
  const dup = await prisma.user.findUnique({ where: { email } });
  if (dup) return NextResponse.json({ error: { code: 'CONFLICT', message: '이미 가입된 이메일입니다. 로그인 후 참여하세요.' } }, { status: 409 });
  const passwordHash = await hashPassword(b.password);
  const user = await prisma.user.create({ data: { name: b.name.trim(), email, passwordHash, termsAcceptedAt: new Date(), termsVersion: '1.0' } });
  await prisma.enrollment.create({ data: { userId: user.id, classId: inv.classId, role: inv.role } });
  await prisma.classInvitation.update({ where: { id: inv.id }, data: { usedCount: { increment: 1 } } });
  await issueSessionCookie({ id: user.id, name: user.name, email: user.email, role: user.globalRole, sessionVersion: user.sessionVersion });
  return NextResponse.json({ data: { classId: inv.classId } }, { status: 201 });
}
