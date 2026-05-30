import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isManagementRole, getAssignableRoles, RoleSchema, MAX_INVITE_DAYS } from '@campfire/shared';
import { generateInviteToken, isInvitationUsable } from '@/lib/invite-token';
import { env } from '@/lib/env';

async function authorize(classId: string) {
  const session = await auth();
  if (!session?.user) return { error: NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 }) };
  const isAdmin = session.user.role === 'ADMIN';
  let actorRole: string | undefined;
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId } } });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return { error: NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 }) };
    }
    actorRole = enrollment.role;
  }
  return { session, isAdmin, actorRole };
}

export async function POST(req: Request, { params }: { params: Promise<{ classId: string }> }) {
  const { classId } = await params;
  const a = await authorize(classId);
  if (a.error) return a.error;
  const body = (await req.json().catch(() => ({}))) as { role?: unknown; expiresAt?: unknown };
  const parsedRole = RoleSchema.safeParse(body.role);
  if (!parsedRole.success) return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'role 잘못됨' } }, { status: 400 });
  const assignable = getAssignableRoles({ isAdmin: a.isAdmin!, actorRole: a.actorRole, targetRole: undefined, isSelf: false });
  if (!assignable.includes(parsedRole.data)) return NextResponse.json({ error: { code: 'FORBIDDEN', message: '이 역할로 초대할 권한이 없습니다' } }, { status: 403 });
  if (typeof body.expiresAt !== 'string') return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'expiresAt 필수' } }, { status: 400 });
  const expiresAt = new Date(body.expiresAt);
  const now = Date.now();
  if (isNaN(expiresAt.getTime()) || expiresAt.getTime() <= now) return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '만료일은 미래여야 합니다' } }, { status: 400 });
  if (expiresAt.getTime() > now + MAX_INVITE_DAYS * 86400_000) return NextResponse.json({ error: { code: 'BAD_REQUEST', message: `만료일은 최대 ${MAX_INVITE_DAYS}일 이내` } }, { status: 400 });
  const token = generateInviteToken();
  const inv = await prisma.classInvitation.create({ data: { classId, role: parsedRole.data, token, createdById: a.session!.user.id, expiresAt } });
  return NextResponse.json({ data: { id: inv.id, classId: inv.classId, role: inv.role, url: `${env.auth.nextauthUrl}/join/${inv.token}`, expiresAt: inv.expiresAt.toISOString(), createdAt: inv.createdAt.toISOString(), usedCount: inv.usedCount } }, { status: 201 });
}

export async function GET(_req: Request, { params }: { params: Promise<{ classId: string }> }) {
  const { classId } = await params;
  const a = await authorize(classId);
  if (a.error) return a.error;
  const rows = await prisma.classInvitation.findMany({ where: { classId, revokedAt: null }, orderBy: { createdAt: 'desc' } });
  const now = new Date();
  const data = rows.filter((r) => isInvitationUsable(r, now)).map((r) => ({ id: r.id, classId: r.classId, role: r.role, url: `${env.auth.nextauthUrl}/join/${r.token}`, expiresAt: r.expiresAt.toISOString(), createdAt: r.createdAt.toISOString(), usedCount: r.usedCount }));
  return NextResponse.json({ data });
}
