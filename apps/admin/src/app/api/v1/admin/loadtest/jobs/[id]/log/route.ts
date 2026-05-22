import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { agentGetLog, AgentError } from '@/lib/loadtest-agent-client';

export const GET = withErrorHandler(
  async (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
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
    const tail = Math.min(
      parseInt(req.nextUrl.searchParams.get('tail') ?? '200', 10) || 200,
      2000,
    );
    const job = await prisma.loadtestJob.findUnique({
      where: { id },
      include: { bot: { select: { id: true, publicIp: true, privateIp: true, agentPort: true } } },
    });
    if (!job) {
      return NextResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
    }
    try {
      const text = await agentGetLog(job.bot, secret, id, tail);
      return new NextResponse(text, {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    } catch (err) {
      if (err instanceof AgentError && err.code === 'not_found') {
        return NextResponse.json({ error: { code: 'LOG_NOT_FOUND' } }, { status: 404 });
      }
      throw err;
    }
  },
);
