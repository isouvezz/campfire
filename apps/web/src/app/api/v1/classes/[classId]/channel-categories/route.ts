import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isManagementRole } from '@campfire/shared';

const CLASS_ID_REGEX = /^[a-z0-9-]{1,64}$/i;
const NAME_MAX = 50;

function err(code: string, message: string, status: number): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ classId: string }> },
): Promise<NextResponse> {
  const { classId } = await params;
  if (!CLASS_ID_REGEX.test(classId)) return err('VALIDATION_ERROR', 'invalid classId', 400);

  const session = await auth();
  if (!session?.user?.id) return err('UNAUTHORIZED', 'Not authenticated', 401);

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { role: true },
  });
  if (!enrollment) return err('FORBIDDEN', 'Not enrolled', 403);

  const categories = await prisma.channelCategory.findMany({
    where: { classId },
    orderBy: { position: 'asc' },
    select: { id: true, name: true, position: true, createdAt: true, updatedAt: true },
  });
  return NextResponse.json({ categories });
}

interface CreateBody { name: string; }

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ classId: string }> },
): Promise<NextResponse> {
  const { classId } = await params;
  if (!CLASS_ID_REGEX.test(classId)) return err('VALIDATION_ERROR', 'invalid classId', 400);

  const session = await auth();
  if (!session?.user?.id) return err('UNAUTHORIZED', 'Not authenticated', 401);

  const isAdmin = (session.user as { id: string; role?: string }).role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId } },
      select: { role: true },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return err('FORBIDDEN', 'instructor+ 권한 필요', 403);
    }
  }

  let body: CreateBody;
  try {
    body = (await req.json()) as CreateBody;
  } catch {
    return err('INVALID_JSON', 'invalid JSON', 400);
  }
  if (typeof body.name !== 'string' || body.name.length < 1 || body.name.length > NAME_MAX) {
    return err('BAD_REQUEST', `name은 1-${NAME_MAX}자 문자열`, 400);
  }
  const name = body.name.trim();
  if (name.length === 0) return err('BAD_REQUEST', 'name 공백 불가', 400);

  try {
    const category = await prisma.$transaction(async (tx) => {
      const max = await tx.channelCategory.aggregate({
        where: { classId },
        _max: { position: true },
      });
      const nextPosition = (max._max.position ?? -1) + 1;
      return tx.channelCategory.create({
        data: { classId, name, position: nextPosition },
      });
    }, { isolationLevel: 'Serializable' });
    return NextResponse.json({ category });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return err('CONFLICT', `카테고리 이름 중복: "${name}"`, 409);
    }
    throw e;
  }
}
