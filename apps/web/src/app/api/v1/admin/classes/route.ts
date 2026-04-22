import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

function isAdmin(role?: string) { return role === 'ADMIN'; }

// 전체 클래스 목록 (admin)
export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user || !isAdmin(session.user.role)) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const classes = await prisma.class.findMany({
    include: { _count: { select: { enrollments: true, channels: true } } },
    orderBy: { createdAt: 'desc' },
  });

  return NextResponse.json({
    data: classes.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      memberCount: c._count.enrollments,
      channelCount: c._count.channels,
      createdAt: c.createdAt.toISOString(),
    })),
  });
});

// 클래스 생성 (admin)
export const POST = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user || !isAdmin(session.user.role)) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const body = (await req.json()) as { name?: string; description?: string };
  if (!body.name?.trim()) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Name required' } }, { status: 400 });
  }

  const cls = await prisma.class.create({
    data: { name: body.name.trim(), description: body.description?.trim() ?? null },
  });

  // 기본 채널 자동 생성
  await prisma.channel.createMany({
    data: [
      { classId: cls.id, name: '일반', type: 'TEXT' },
      { classId: cls.id, name: '공지', type: 'ANNOUNCEMENT' },
      { classId: cls.id, name: '질문', type: 'TEXT' },
    ],
  });

  return NextResponse.json({ data: { id: cls.id, name: cls.name } }, { status: 201 });
});
