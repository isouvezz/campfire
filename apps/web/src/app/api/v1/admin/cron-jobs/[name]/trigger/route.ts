import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { env } from '@/lib/env';

function isAdmin(role?: string): boolean { return role === 'ADMIN'; }

/**
 * POST — 수동 trigger. apps/api의 /internal/cron/trigger로 forward.
 * (executeCron fn registry가 apps/api에 있어 직접 호출 불가)
 */
export async function POST(_req: Request, { params }: { params: Promise<{ name: string }> }): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user || !isAdmin(session.user.role)) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'admin only' } }, { status: 403 });
  }
  const { name } = await params;

  const token = env.internalScheduler.token;
  const apiUrl = env.internalScheduler.url;
  if (!token) {
    return NextResponse.json({ error: { code: 'SERVER_ERROR', message: 'INTERNAL_SCHEDULER_TOKEN not configured' } }, { status: 500 });
  }

  try {
    const r = await fetch(`${apiUrl}/internal/cron/trigger`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-internal-token': token },
      body: JSON.stringify({ name }),
    });
    if (!r.ok) {
      const text = await r.text().catch(() => '');
      return NextResponse.json({ error: { code: 'TRIGGER_FAILED', message: `api responded ${r.status}: ${text}` } }, { status: 502 });
    }
    return NextResponse.json({ data: { triggered: true } });
  } catch (err) {
    return NextResponse.json({ error: { code: 'TRIGGER_FAILED', message: String(err instanceof Error ? err.message : err) } }, { status: 502 });
  }
}
