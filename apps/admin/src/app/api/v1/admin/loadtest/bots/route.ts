import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { agentGetStatus, AgentError } from '@/lib/loadtest-agent-client';

export const GET = withErrorHandler(async (_req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const secret = process.env['LOADTEST_AGENT_SECRET'];
  if (!secret) {
    return NextResponse.json(
      { error: { code: 'CONFIG', message: 'LOADTEST_AGENT_SECRET unset' } },
      { status: 503 },
    );
  }

  const rows = await prisma.loadtestBot.findMany({ orderBy: { id: 'asc' } });
  const bots = await Promise.all(
    rows.map(async (b) => {
      if (!b.enabled) {
        return {
          ...b,
          online: false,
          remainingCapacity: 0,
          runningJobs: [] as Array<unknown>,
          offlineReason: 'disabled',
        };
      }
      try {
        const status = await agentGetStatus(
          { id: b.id, publicIp: b.publicIp, privateIp: b.privateIp, agentPort: b.agentPort },
          secret,
        );
        return {
          ...b,
          online: true,
          remainingCapacity: status.remainingCapacity,
          runningJobs: status.runningJobs,
        };
      } catch (err) {
        return {
          ...b,
          online: false,
          remainingCapacity: 0,
          runningJobs: [] as Array<unknown>,
          offlineReason: err instanceof AgentError ? err.code : String(err),
        };
      }
    }),
  );

  return NextResponse.json({ bots });
});
