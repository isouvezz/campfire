import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';

// 클래스 목록 조회
export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const classes = await prisma.class.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      _count: { select: { enrollments: true, channels: true } },
      enrollments: {
        where: { role: 'INSTRUCTOR' },
        include: { user: { select: { name: true } } },
        take: 3,
      },
    },
  });

  const data = classes.map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description,
    isArchived: (c as Record<string, unknown>)['isArchived'] ?? false,
    memberCount: c._count.enrollments,
    channelCount: c._count.channels,
    instructors: c.enrollments.map((e) => e.user.name),
    createdAt: c.createdAt.toISOString(),
  }));

  return NextResponse.json({ data });
});

// 클래스 생성
export const POST = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const body = (await req.json()) as { name?: string; description?: string; id?: string };
  if (!body.name?.trim()) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Name required' } }, { status: 400 });
  }

  // 선택: 사람이 읽는 클래스 id 직접 지정(예: 2026-sswu). 미지정 시 uuid 자동.
  // URL(/c/{id})·course_id로 쓰이므로 슬러그 형식만 허용.
  const customId = body.id?.trim();
  if (customId !== undefined && customId !== '') {
    if (!/^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]$/.test(customId)) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'id는 소문자 영숫자·하이픈, 2~64자, 영숫자로 시작·끝나야 합니다' } }, { status: 400 });
    }
    const dup = await prisma.class.findUnique({ where: { id: customId }, select: { id: true } });
    if (dup) {
      return NextResponse.json({ error: { code: 'CONFLICT', message: '이미 사용 중인 id입니다' } }, { status: 409 });
    }
  }

  const cls = await prisma.class.create({
    data: {
      ...(customId ? { id: customId } : {}),
      name: body.name.trim(),
      description: body.description?.trim() || null,
      channels: {
        create: [
          { name: '일반', type: 'TEXT', position: 1000 },
          { name: '공지', type: 'ANNOUNCEMENT', position: 2000 },
          { name: '질문', type: 'TEXT', position: 3000 },
        ],
      },
    },
  });

  await logAudit({ userId: session.user.id, action: 'CREATE_CLASS', target: cls.name, details: { classId: cls.id } });

  return NextResponse.json({ data: { id: cls.id, name: cls.name } }, { status: 201 });
});
