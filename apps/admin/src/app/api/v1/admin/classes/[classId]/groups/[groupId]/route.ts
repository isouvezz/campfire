import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { withErrorHandler } from '@/lib/api-error';
import { proxyToWeb } from '@/lib/web-proxy';

type Ctx = { params: Promise<{ classId: string; groupId: string }> };

async function adminGate(): Promise<NextResponse | null> {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }
  return null;
}

export const PATCH = withErrorHandler(async (req: NextRequest, ctx: Ctx) => {
  const denied = await adminGate(); if (denied) return denied;
  const { classId, groupId } = await ctx.params;
  return proxyToWeb(req, `/api/v1/classes/${encodeURIComponent(classId)}/groups/${encodeURIComponent(groupId)}`);
});

export const DELETE = withErrorHandler(async (req: NextRequest, ctx: Ctx) => {
  const denied = await adminGate(); if (denied) return denied;
  const { classId, groupId } = await ctx.params;
  return proxyToWeb(req, `/api/v1/classes/${encodeURIComponent(classId)}/groups/${encodeURIComponent(groupId)}`);
});
