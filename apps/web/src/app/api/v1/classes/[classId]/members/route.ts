import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { RoleSchema, isManagementRole, type ClassRole } from '@campfire/shared';
import { LECTURE_BOT_EMAIL } from '@/lib/lecture-system-message';

// 멤버 목록 조회
export const GET = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;

  // 요청자가 해당 클래스에 등록되어 있는지 확인 (ADMIN은 예외)
  if (session.user.role !== 'ADMIN') {
    const myEnrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId } },
    });
    if (!myEnrollment) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } }, { status: 403 });
    }
  }

  // Optional filters: ?search=foo&role=STUDENT
  const url = new URL(req.url);
  const search = url.searchParams.get('search')?.trim() ?? '';
  const roleFilter = url.searchParams.get('role') ?? '';
  const parsedRoleFilter = roleFilter ? RoleSchema.safeParse(roleFilter) : null;

  const where: Prisma.EnrollmentWhereInput = {
    classId,
    ...(parsedRoleFilter && parsedRoleFilter.success ? { role: parsedRoleFilter.data } : {}),
    user: {
      // 탈퇴(비활성) 사용자는 멤버 명단에서 숨김
      isActive: true,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' as const } },
              { email: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    },
  };

  const enrollments = await prisma.enrollment.findMany({
    where,
    take: 200,
    include: { user: { select: { id: true, name: true, email: true, avatarUrl: true, status: true, statusMessage: true, statusEmoji: true } } },
    orderBy: [{ role: 'asc' }, { enrolledAt: 'asc' }],
  });

  const data = enrollments.map((e) => ({
    userId: e.user.id,
    name: e.user.name,
    email: e.user.email,
    avatarUrl: e.user.avatarUrl,
    role: e.role,
    status: e.user.status,
    statusMessage: e.user.statusMessage,
    statusEmoji: e.user.statusEmoji,
    enrolledAt: e.enrolledAt.toISOString(),
    joinedAt: e.enrolledAt.toISOString(),
  }));

  return NextResponse.json({ data });
});

// 멤버 추가 (강사/어드민만)
export const POST = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;
  const body = (await req.json()) as { email?: string; role?: string };

  if (!body.email) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'email required' } }, { status: 400 });
  }

  // 권한 확인
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId } },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Only instructors can add members' } }, { status: 403 });
    }
  }

  // 유저 찾기
  const user = await prisma.user.findUnique({ where: { email: body.email } });
  if (!user) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'User not found with this email' } }, { status: 404 });
  }

  // 이미 등록되어 있는지 확인
  const existing = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: user.id, classId } },
  });
  if (existing) {
    return NextResponse.json({ error: { code: 'CONFLICT', message: 'User already enrolled' } }, { status: 409 });
  }

  const parsedRole = RoleSchema.safeParse(body.role);
  let role: ClassRole = parsedRole.success ? parsedRole.data : 'STUDENT';

  // 권한 escalation 방지: ADMIN 만 management 역할(INSTRUCTOR/ASSISTANT/MANAGER) 부여 가능.
  // non-ADMIN management 가 신규 멤버를 INSTRUCTOR로 추가해 권한 사다리 만드는 패턴 차단.
  if (!isAdmin && isManagementRole(role)) {
    role = 'STUDENT';
  }

  await prisma.enrollment.create({
    data: { userId: user.id, classId, role },
  });

  // 알림봇 자동 메시지 — 강의 봇은 제외하고 가장 먼저 만들어진 봇(시드 알림봇)을 결정적으로 선택.
  // (무순서 findFirst면 강의 봇 등 다른 봇이 입퇴장 알림 작성자로 잘못 뽑힐 수 있음.)
  const bot = await prisma.user.findFirst({
    where: { globalRole: 'BOT', email: { not: LECTURE_BOT_EMAIL } },
    orderBy: { createdAt: 'asc' },
  });
  if (bot) {
    const generalChannel = await prisma.channel.findFirst({ where: { classId, type: 'TEXT' } });
    if (generalChannel) {
      await prisma.message.create({
        data: {
          channelId: generalChannel.id,
          userId: bot.id,
          content: `📢 **${user.name}**님이 클래스에 참여했습니다.`,
        },
      });
    }
  }

  return NextResponse.json({
    data: { userId: user.id, name: user.name, email: user.email, role },
  }, { status: 201 });
});

// 멤버 역할 변경 (강사/어드민만)
export const PATCH = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;
  const body = (await req.json()) as { userId?: string; role?: string };

  if (!body.userId || !body.role) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'userId and role required' } }, { status: 400 });
  }

  const parsedRole = RoleSchema.safeParse(body.role);
  if (!parsedRole.success) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid role' } }, { status: 400 });
  }

  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId } },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Only instructors can change roles' } }, { status: 403 });
    }
  }

  const target = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: body.userId, classId } },
  });
  if (!target) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Enrollment not found' } }, { status: 404 });
  }

  // 권한 escalation 방지: ADMIN 만 management 역할 부여/철회 가능.
  // 또한 non-ADMIN 은 이미 management 역할 보유 멤버 강등도 차단(권한 다툼 방지).
  if (!isAdmin) {
    if (isManagementRole(parsedRole.data)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'ADMIN 만 관리권한 역할 부여 가능' } }, { status: 403 });
    }
    if (isManagementRole(target.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: '관리권한 역할 변경은 ADMIN 만 가능' } }, { status: 403 });
    }
  }

  const updated = await prisma.enrollment.update({
    where: { id: target.id },
    data: { role: parsedRole.data },
    include: { user: { select: { id: true, name: true } } },
  });

  return NextResponse.json({
    data: { userId: updated.userId, name: updated.user.name, role: updated.role },
  });
});

// 멤버 제거 (강사/어드민만)
export const DELETE = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;
  const body = (await req.json()) as { userId?: string };

  if (!body.userId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'userId required' } }, { status: 400 });
  }

  // 자기 자신은 이 API로 제거 불가 (UB-3 탈퇴 사용)
  if (body.userId === session.user.id) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Use leave endpoint to leave yourself' } }, { status: 403 });
  }

  // 권한 확인
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId } },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Only instructors can remove members' } }, { status: 403 });
    }
  }

  const target = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: body.userId, classId } },
  });
  if (!target) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Enrollment not found' } }, { status: 404 });
  }

  // 대상이 매니저(관리 권한자)인 경우 어드민만 제거 가능 (권한상승 차단)
  if (!isAdmin && isManagementRole(target.role)) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '매니저는 어드민 페이지에서 관리하세요' } }, { status: 403 });
  }

  await prisma.enrollment.delete({
    where: { id: target.id },
  });

  return NextResponse.json({ data: { ok: true } });
});
