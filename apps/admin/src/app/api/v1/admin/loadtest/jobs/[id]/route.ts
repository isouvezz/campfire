import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { agentDeleteJob, AgentError } from '@/lib/loadtest-agent-client';

export const DELETE = withErrorHandler(
  async (_req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
    const session = await auth();
    if (!session?.user || session.user.role !== 'ADMIN') {
      return NextResponse.json(
        { error: { code: 'FORBIDDEN', message: 'Admin only' } },
        { status: 403 },
      );
    }
    const secret = process.env['LOADTEST_AGENT_SECRET'];
    if (!secret) {
      return NextResponse.json(
        { error: { code: 'CONFIG', message: 'LOADTEST_AGENT_SECRET unset' } },
        { status: 503 },
      );
    }

    const { id } = await ctx.params;
    const job = await prisma.loadtestJob.findUnique({
      where: { id },
      include: { bot: { select: { id: true, publicIp: true, privateIp: true, agentPort: true } } },
    });
    if (!job) {
      return NextResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
    }
    if (job.status !== 'RUNNING' && job.status !== 'PENDING') {
      return NextResponse.json(
        { error: { code: 'ALREADY_FINISHED', status: job.status } },
        { status: 409 },
      );
    }
    try {
      await agentDeleteJob(job.bot, secret, id);
    } catch (err) {
      if (!(err instanceof AgentError && err.code === 'not_found')) throw err;
      // agent already cleaned up — proceed with DB update
    }
    const updated = await prisma.loadtestJob.update({
      where: { id },
      data: { status: 'STOPPED', endedAt: new Date() },
    });
    return NextResponse.json({ job: updated });
  },
);
