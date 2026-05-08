import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';
import { RoleSchema, type ClassRole } from '@campfire/shared';

type RouteContext = { params: Promise<{ classId: string }> };

export const POST = withErrorHandler(async (req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { classId } = await ctx.params;
  const { email, role } = (await req.json()) as { email: string; role: string };

  if (!email?.trim()) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '이메일 필수' } }, { status: 400 });
  }

  const user = await prisma.user.findUnique({ where: { email: email.trim() } });
  if (!user) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: '해당 ���메일의 유저를 찾을 수 없습니다' } }, { status: 404 });
  }

  const existing = await prisma.enrollment.findFirst({
    where: { userId: user.id, classId },
  });
  if (existing) {
    return NextResponse.json({ error: { code: 'CONFLICT', message: '이미 등록된 멤버입니다' } }, { status: 409 });
  }

  const parsedRole = RoleSchema.safeParse(role);
  const finalRole: ClassRole = parsedRole.success ? parsedRole.data : 'STUDENT';

  const enrollment = await prisma.enrollment.create({
    data: { userId: user.id, classId, role: finalRole },
    include: { user: { select: { id: true, name: true, email: true } } },
  });

  await logAudit({ userId: session.user.id, action: 'MEMBER_ADD', target: classId, details: { email, role } });

  return NextResponse.json({ data: enrollment }, { status: 201 });
});
