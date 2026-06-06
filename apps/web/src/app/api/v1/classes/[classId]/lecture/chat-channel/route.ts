import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { withErrorHandler } from '@/lib/api-error';
import { canViewClass } from '@/lib/group-permissions';
import { getOrCreateLectureChannel } from '@/lib/lecture-chat-channel';

type Ctx = { params: Promise<{ classId: string }> };

export const GET = withErrorHandler(async (_req: NextRequest, ctx: Ctx) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await ctx.params;
  if (!(await canViewClass(session.user.id, session.user.role, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not authorized' } }, { status: 403 });
  }
  const channelId = await getOrCreateLectureChannel(classId);
  return NextResponse.json({ data: { channelId } });
});
