import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

function isAdmin(role?: string): boolean { return role === 'ADMIN'; }

/** PATCH — enable/disable 토글. body: { enabled: boolean } */
export async function PATCH(req: Request, { params }: { params: Promise<{ name: string }> }): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user || !isAdmin(session.user.role)) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'admin only' } }, { status: 403 });
  }
  const { name } = await params;
  const body = await req.json().catch(() => null) as { enabled?: unknown } | null;
  if (typeof body?.enabled !== 'boolean') {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'enabled boolean required' } }, { status: 400 });
  }

  try {
    const updated = await prisma.cronJob.update({
      where: { name },
      data: { enabled: body.enabled },
      select: { name: true, enabled: true },
    });
    return NextResponse.json({ data: updated });
  } catch {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'cron job not found' } }, { status: 404 });
  }
}
