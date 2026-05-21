import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isManagementRole } from '@campfire/shared';

const NAME_MAX = 50;

function err(code: string, message: string, status: number): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}

async function authorize(id: string, userId: string, userRole: string | undefined) {
  const category = await prisma.channelCategory.findUnique({
    where: { id },
    select: { id: true, classId: true },
  });
  if (!category) return { status: 404, category: null };

  const isAdmin = userRole === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId, classId: category.classId } },
      select: { role: true },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) return { status: 403, category: null };
  }
  return { status: 200, category };
}

interface PatchBody { name?: string; position?: number; }

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await params;

  const session = await auth();
  if (!session?.user?.id) return err('UNAUTHORIZED', 'Not authenticated', 401);
  const role = (session.user as { id: string; role?: string }).role;

  const authz = await authorize(id, session.user.id, role);
  if (authz.status === 404) return err('NOT_FOUND', '카테고리 없음', 404);
  if (authz.status === 403) return err('FORBIDDEN', 'instructor+ 권한 필요', 403);

  let body: PatchBody;
  try {
    body = (await req.json()) as PatchBody;
  } catch {
    return err('INVALID_JSON', 'invalid JSON', 400);
  }
  const data: { name?: string; position?: number } = {};
  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || body.name.length < 1 || body.name.length > NAME_MAX) {
      return err('BAD_REQUEST', `name은 1-${NAME_MAX}자`, 400);
    }
    const trimmed = body.name.trim();
    if (trimmed.length === 0) return err('BAD_REQUEST', 'name 공백 불가', 400);
    data.name = trimmed;
  }
  if (body.position !== undefined) {
    if (typeof body.position !== 'number' || !Number.isFinite(body.position)) {
      return err('BAD_REQUEST', 'position은 number', 400);
    }
    data.position = body.position;
  }
  if (Object.keys(data).length === 0) return err('BAD_REQUEST', '변경할 필드 없음', 400);

  try {
    const updated = await prisma.channelCategory.update({ where: { id }, data });
    return NextResponse.json({ category: updated });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return err('CONFLICT', `카테고리 이름 중복`, 409);
    }
    throw e;
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await params;

  const session = await auth();
  if (!session?.user?.id) return err('UNAUTHORIZED', 'Not authenticated', 401);
  const role = (session.user as { id: string; role?: string }).role;

  const authz = await authorize(id, session.user.id, role);
  if (authz.status === 404) return err('NOT_FOUND', '카테고리 없음', 404);
  if (authz.status === 403) return err('FORBIDDEN', 'instructor+ 권한 필요', 403);
  const { classId } = authz.category!;

  await prisma.$transaction(async (tx) => {
    // categoryId=null 채널의 현재 max position
    const max = await tx.channel.aggregate({
      where: { classId, categoryId: null },
      _max: { position: true },
    });
    const baseline = max._max.position ?? -1;

    // 본 카테고리 안 채널 가져오기 (현재 position 보존)
    const channels = await tx.channel.findMany({
      where: { categoryId: id },
      orderBy: { position: 'asc' },
      select: { id: true },
    });

    // 채널 categoryId=null + position 재할당 (baseline + 1, +2, ...)
    for (let i = 0; i < channels.length; i++) {
      await tx.channel.updateMany({
        where: { id: channels[i]!.id },
        data: { categoryId: null, position: baseline + 1 + i },
      });
    }

    await tx.channelCategory.delete({ where: { id } });
  });

  return NextResponse.json({ ok: true });
}
