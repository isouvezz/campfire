import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';
import { rateLimit } from '@/lib/rate-limit';
import { RoleSchema, type ClassRole } from '@campfire/shared';

type RouteContext = { params: Promise<{ classId: string }> };

interface BulkMemberInput {
  email: string;
  role: string;
}

// 한국어 라벨 → enum 매핑 (CSV 운영 편의)
// 옛 'TA'·'조교' 라벨은 ASSISTANT로 호환 매핑 (점진 이행)
const ROLE_KO_TO_ENUM: Record<string, ClassRole> = {
  '강사': 'INSTRUCTOR',
  '보조강사': 'ASSISTANT',
  '조교': 'ASSISTANT',
  'TA': 'ASSISTANT',
  '매니저': 'MANAGER',
  '멘토': 'MENTOR',
  '수강생': 'STUDENT',
  '학생': 'STUDENT',
};

function normalizeRole(input: string | undefined): ClassRole | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  // 1) enum 직매칭 (대소문자 정규화)
  const upper = trimmed.toUpperCase();
  const parsed = RoleSchema.safeParse(upper);
  if (parsed.success) return parsed.data;
  // 2) 한국어 라벨 매핑
  if (trimmed in ROLE_KO_TO_ENUM) return ROLE_KO_TO_ENUM[trimmed]!;
  return null;
}

export const POST = withErrorHandler(async (req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  // Rate limit: 3 bulk ops per minute per IP
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  if (!rateLimit(ip, 3, 60_000)) {
    return NextResponse.json(
      { error: { code: 'RATE_LIMITED', message: 'Too many bulk requests. Try again later.' } },
      { status: 429 },
    );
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

      const normalized = normalizeRole(member.role);
      if (!normalized) {
        results.push({ email: member.email, success: false, error: 'Invalid role' });
        continue;
      }

      await prisma.enrollment.upsert({
        where: { userId_classId: { userId: user.id, classId } },
        create: { userId: user.id, classId, role: normalized },
        update: { role: normalized },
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
