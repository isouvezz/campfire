import { NextRequest, NextResponse } from 'next/server';
import { hash } from 'bcryptjs';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';

export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const url = req.nextUrl;
  const role = url.searchParams.get('role');
  const classId = url.searchParams.get('classId');
  const q = url.searchParams.get('q');
  const cursor = url.searchParams.get('cursor');
  const limitParam = url.searchParams.get('limit');
  const limit = Math.min(Math.max(parseInt(limitParam ?? '50', 10) || 50, 1), 100);

  const where: Record<string, unknown> = {};

  // role + classId가 함께 오면 동일 enrollment row에서 둘 다 만족하는 사용자만 (예: 'cls-x의 보조강사').
  // 한쪽만 오면 그 조건만. role이 globalRole인 경우는 enrollment와 무관 — classId와 AND 조합.
  const enrollmentSomeFilter: Record<string, unknown> = {};
  if (classId && classId !== 'all') enrollmentSomeFilter['classId'] = classId;
  if (role) {
    const globalRoles = ['ADMIN', 'USER', 'BOT'];
    const classRoles = ['INSTRUCTOR', 'ASSISTANT', 'MANAGER', 'MENTOR', 'STUDENT'];
    if (globalRoles.includes(role)) {
      where['globalRole'] = role;
    } else if (classRoles.includes(role)) {
      enrollmentSomeFilter['role'] = role;
    }
  }
  if (Object.keys(enrollmentSomeFilter).length > 0) {
    where['enrollments'] = { some: enrollmentSomeFilter };
  }

  if (q) {
    where['OR'] = [
      { name: { contains: q, mode: 'insensitive' } },
      { email: { contains: q, mode: 'insensitive' } },
    ];
  }

  const users = await prisma.user.findMany({
    where,
    select: {
      id: true,
      email: true,
      name: true,
      globalRole: true,
      isActive: true,
      createdAt: true,
      enrollments: {
        select: {
          role: true,
          class: { select: { id: true, name: true } },
        },
        // 표시 일관성 — 클래스명 사전순 정렬
        orderBy: { class: { name: 'asc' } },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });

  const hasMore = users.length > limit;
  const items = hasMore ? users.slice(0, limit) : users;
  const nextCursor = hasMore ? items[items.length - 1]?.id : null;

  const data = items.map((u) => ({
    id: u.id,
    email: u.email,
    name: u.name,
    globalRole: u.globalRole,
    isActive: u.isActive,
    createdAt: u.createdAt,
    enrollmentCount: u.enrollments.length,
    classes: u.enrollments.map((e) => ({
      id: e.class.id,
      name: e.class.name,
      role: e.role,
    })),
  }));

  return NextResponse.json({ data, pagination: { nextCursor, hasMore } });
});

export const POST = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const body = await req.json() as { name: string; email: string; password: string; globalRole?: string };
  const { name, email, password, globalRole } = body;

  if (!name || !email || !password) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'name, email, and password are required' } },
      { status: 400 },
    );
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return NextResponse.json(
      { error: { code: 'CONFLICT', message: 'Email already in use' } },
      { status: 409 },
    );
  }

  const validRoles = ['ADMIN', 'USER', 'BOT'];
  const role = globalRole && validRoles.includes(globalRole) ? globalRole : 'USER';

  const passwordHash = await hash(password, 12);

  const user = await prisma.user.create({
    data: { name, email, passwordHash, globalRole: role as 'ADMIN' | 'USER' | 'BOT' },
    select: { id: true, email: true, name: true, globalRole: true, isActive: true, createdAt: true },
  });

  await logAudit({
    userId: session.user.id,
    action: 'user.create',
    target: user.id,
    details: { email, globalRole: role },
  });

  return NextResponse.json({ data: user }, { status: 201 });
});
