import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isInvitationUsable } from '@/lib/invite-token';

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await prisma.classInvitation.findUnique({ where: { token }, include: { class: { select: { name: true } } } });
  if (!inv) return NextResponse.json({ error: { code: 'NOT_FOUND', message: '유효하지 않은 초대입니다' } }, { status: 404 });
  if (!isInvitationUsable(inv)) return NextResponse.json({ error: { code: 'GONE', message: '만료되었거나 비활성화된 초대입니다' } }, { status: 410 });
  return NextResponse.json({ data: { classId: inv.classId, className: inv.class.name, role: inv.role } });
}
