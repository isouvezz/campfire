import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';
import { canManageChannelMeta, canAccessChannelContent } from '@/lib/permissions/channel-access';
import { emitChannelAccessChanged } from '@/lib/socket-emitter';

// 비공개 채널 멤버 목록 조회
export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId } = await params;

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { classId: true, isPrivate: true },
  });

  if (!channel || !channel.isPrivate) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Private channel not found' } }, { status: 404 });
  }

  // 멤버 리스트 조회 권한 — 메타 또는 콘텐츠 권한자만. 비멤버 STUDENT는 채널 ID를 알아도 차단.
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    select: { role: true },
  });
  const [canMeta, canContent] = await Promise.all([
    canManageChannelMeta({
      channelId, userId: session.user.id, classId: channel.classId,
      enrollment, userRole: session.user.role,
    }),
    canAccessChannelContent({
      channelId, userId: session.user.id, classId: channel.classId,
      enrollment, userRole: session.user.role,
    }),
  ]);
  if (!canMeta && !canContent) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot view members' } }, { status: 403 });
  }

  const members = await prisma.channelMember.findMany({
    // 탈퇴(비활성) 사용자는 채널 멤버 명단에서 숨김
    where: { channelId, user: { isActive: true } },
    include: { user: { select: { id: true, name: true, avatarUrl: true } } },
    orderBy: { createdAt: 'asc' },
  });

  return NextResponse.json({
    data: members.map((m) => ({ userId: m.user.id, userName: m.user.name, avatarUrl: m.user.avatarUrl })),
  });
});

// 비공개 채널에 멤버 추가 (관리 권한자: 강사·보조강사·매니저/어드민만)
export const POST = withErrorHandler(async (req: Request, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId } = await params;
  const body = (await req.json()) as { userId?: string };

  if (!body.userId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'userId required' } }, { status: 400 });
  }

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { classId: true, isPrivate: true },
  });

  if (!channel || !channel.isPrivate) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Private channel not found' } }, { status: 404 });
  }

  // 관리 권한자(강사·보조강사·매니저)/어드민만 멤버 추가 가능
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
  });

  if (!isManagementRole(enrollment?.role) && session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Only instructors can add members' } }, { status: 403 });
  }

  // 대상 유저가 클래스에 등록되어 있는지 확인
  const targetEnrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: body.userId, classId: channel.classId } },
  });

  if (!targetEnrollment) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'User is not enrolled in this class' } }, { status: 400 });
  }

  await prisma.channelMember.upsert({
    where: { channelId_userId: { channelId, userId: body.userId } },
    update: {},
    create: { channelId, userId: body.userId },
  });

  // 추가된 멤버에게 채널 접근 변경 알림
  try {
    await emitChannelAccessChanged([body.userId]);
  } catch (err) {
    console.error('[channel members POST] socket emit failed:', err);
  }

  return NextResponse.json({ data: { ok: true } }, { status: 201 });
});

// 비공개 채널에서 멤버 제거
export const DELETE = withErrorHandler(async (req: Request, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId } = await params;
  const body = (await req.json()) as { userId?: string };

  if (!body.userId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'userId required' } }, { status: 400 });
  }

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { classId: true, isPrivate: true },
  });

  if (!channel || !channel.isPrivate) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Private channel not found' } }, { status: 404 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
  });

  if (!isManagementRole(enrollment?.role) && session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Only instructors can remove members' } }, { status: 403 });
  }

  await prisma.channelMember.deleteMany({
    where: { channelId, userId: body.userId },
  });

  // 접근권 잃은 멤버의 알림 구독(ALL/끄기) 정리 — 비공개 채널 메시지가 ALL 푸시로 새지 않도록.
  await prisma.channelNotificationSetting.deleteMany({
    where: { channelId, userId: body.userId },
  });

  // 제거된 멤버에게 채널 접근 변경 알림
  try {
    await emitChannelAccessChanged([body.userId]);
  } catch (err) {
    console.error('[channel members DELETE] socket emit failed:', err);
  }

  return NextResponse.json({ data: { ok: true } });
});
