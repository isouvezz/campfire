import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canManageChannelMeta } from '@/lib/permissions/channel-access';
import { isManagementRole } from '@campfire/shared';
import { emitChannelAccessChanged } from '@/lib/socket-emitter';

const AddGroupsSchema = z.object({
  groupIds: z.array(z.string().min(1)).min(1).max(20),
});

export const POST = withErrorHandler(async (
  req: Request, { params }: { params: Promise<{ channelId: string }> },
) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { channelId } = await params;
  const body = await req.json();
  const parsed = AddGroupsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'Invalid body' } }, { status: 400 });
  }

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { id: true, classId: true, isPrivate: true },
  });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    select: { role: true },
  });
  const allowed = await canManageChannelMeta({
    channelId, userId: session.user.id, classId: channel.classId,
    enrollment, userRole: session.user.role,
  });
  if (!allowed) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot manage groups' } }, { status: 403 });
  }
  // canManageChannelMeta는 공개 채널/사설 멤버에게 '가시성'으로 true를 줄 수 있어, 그룹 ACL '변경'은
  // 관리 역할(MANAGER/ADMIN)로 한 번 더 게이트한다(members 라우트와 동일). 일반 학생의 ACL 변경 차단.
  if (!isManagementRole(enrollment?.role) && session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Only managers can manage channel groups' } }, { status: 403 });
  }

  // 클래스 소속 검증
  const validGroups = await prisma.group.findMany({
    where: { classId: channel.classId, id: { in: parsed.data.groupIds } },
    select: { id: true },
  });
  if (validGroups.length !== parsed.data.groupIds.length) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'Some groupIds do not belong to this class' } }, { status: 400 });
  }

  await prisma.channelGroup.createMany({
    data: validGroups.map((g) => ({ channelId, groupId: g.id })),
    skipDuplicates: true,
  });

  // 추가된 그룹의 멤버 전체에게 채널 접근 변경 알림
  try {
    const groupMembers = await prisma.groupMember.findMany({
      where: { groupId: { in: validGroups.map((g) => g.id) } },
      select: { userId: true },
    });
    await emitChannelAccessChanged(groupMembers.map((m) => m.userId));
  } catch (err) {
    console.error('[channel groups POST] socket emit failed:', err);
  }

  return NextResponse.json({ data: { added: validGroups.map((g) => g.id) } });
});
