import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { CreateChannelSchema } from '@campfire/shared';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });

  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } }, { status: 403 });
  }

  const channels = await prisma.channel.findMany({
    where: { classId },
    orderBy: { createdAt: 'asc' },
  });

  const data = channels.map((ch) => ({
    id: ch.id,
    classId: ch.classId,
    name: ch.name,
    type: ch.type,
    createdAt: ch.createdAt.toISOString(),
  }));

  return NextResponse.json({ data });
});

export const POST = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });

  if (!enrollment || (enrollment.role !== 'INSTRUCTOR' && session.user.role !== 'ADMIN')) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Only instructors can create channels' } }, { status: 403 });
  }

  const body: unknown = await req.json();
  const parsed = CreateChannelSchema.safeParse({ ...body as Record<string, unknown>, classId });

  if (!parsed.success) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid input', details: parsed.error.flatten() } }, { status: 400 });
  }

  const channel = await prisma.channel.create({
    data: {
      classId: parsed.data.classId,
      name: parsed.data.name,
      type: parsed.data.type,
    },
  });

  return NextResponse.json({
    data: {
      id: channel.id,
      classId: channel.classId,
      name: channel.name,
      type: channel.type,
      createdAt: channel.createdAt.toISOString(),
    },
  }, { status: 201 });
});
