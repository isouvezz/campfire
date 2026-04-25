import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';

type RouteContext = { params: Promise<{ classId: string }> };

interface BulkMemberInput {
  email: string;
  role: 'INSTRUCTOR' | 'TA' | 'STUDENT';
}

export const POST = withErrorHandler(async (req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { classId } = await ctx.params;

  const classExists = await prisma.class.findUnique({ where: { id: classId } });
  if (!classExists) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: 'Class not found' } },
      { status: 404 },
    );
  }

  const body = await req.json() as { members: BulkMemberInput[] };
  const members = body.members;

  if (!Array.isArray(members) || members.length === 0) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'members array is required and must not be empty' } },
      { status: 400 },
    );
  }

  const results: Array<{ email: string; success: boolean; error?: string }> = [];

  for (const member of members) {
    try {
      const user = await prisma.user.findUnique({ where: { email: member.email } });
      if (!user) {
        results.push({ email: member.email, success: false, error: 'User not found' });
        continue;
      }

      const validRoles = ['INSTRUCTOR', 'TA', 'STUDENT'] as const;
      if (!validRoles.includes(member.role)) {
        results.push({ email: member.email, success: false, error: 'Invalid role' });
        continue;
      }

      await prisma.enrollment.upsert({
        where: { userId_classId: { userId: user.id, classId } },
        create: { userId: user.id, classId, role: member.role },
        update: { role: member.role },
      });

      results.push({ email: member.email, success: true });
    } catch {
      results.push({ email: member.email, success: false, error: 'Unexpected error' });
    }
  }

  const successCount = results.filter((r) => r.success).length;

  await logAudit({
    userId: session.user.id,
    action: 'class.members.bulk_add',
    target: classId,
    details: { total: members.length, success: successCount, failed: members.length - successCount },
  });

  return NextResponse.json({ data: { results, summary: { total: members.length, success: successCount, failed: members.length - successCount } } });
});
