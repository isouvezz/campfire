import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { withErrorHandler } from '@/lib/api-error';
import { proxyToWeb } from '@/lib/web-proxy';

type Ctx = { params: Promise<{ classId: string; groupId: string }> };

export const GET = withErrorHandler(async (req: NextRequest, ctx: Ctx) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }
  const { classId, groupId } = await ctx.params;
  return proxyToWeb(req, `/api/v1/classes/${encodeURIComponent(classId)}/groups/${encodeURIComponent(groupId)}/members`);
});

export const POST = withErrorHandler(async (req: NextRequest, ctx: Ctx) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }
  const { classId, groupId } = await ctx.params;
  return proxyToWeb(req, `/api/v1/classes/${encodeURIComponent(classId)}/groups/${encodeURIComponent(groupId)}/members`);
});
