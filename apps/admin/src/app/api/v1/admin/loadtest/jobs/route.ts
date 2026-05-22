import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';
import { agentPostJob, AgentError } from '@/lib/loadtest-agent-client';

const PostSchema = z.object({
  botId: z.string().min(1),
  kind: z.enum(['CLASSROOM', 'VOICE']),
  targetId: z.string().min(1),
  publisherCount: z.number().int().min(1).max(350),
  videoEnabled: z.boolean(),
  durationMin: z.number().int().min(1).max(120),
});

function roomNameOf(kind: 'CLASSROOM' | 'VOICE', targetId: string) {
  return kind === 'CLASSROOM' ? `class-${targetId}` : `voice-${targetId}`;
}

export const POST = withErrorHandler(async (req: NextRequest) => {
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

  const parsed = PostSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: 'INVALID', issues: parsed.error.issues } },
      { status: 400 },
    );
  }
  const input = parsed.data;
  // CLASSROOM은 항상 video ON (agent로 전달 시 강제)
  const videoEnabled = input.kind === 'CLASSROOM' ? true : input.videoEnabled;

  const bot = await prisma.loadtestBot.findUnique({ where: { id: input.botId } });
  if (!bot || !bot.enabled) {
    return NextResponse.json({ error: { code: 'BOT_UNAVAILABLE' } }, { status: 400 });
  }

  if (input.kind === 'CLASSROOM') {
    const cls = await prisma.class.findUnique({
      where: { id: input.targetId },
      select: { id: true },
    });
    if (!cls) return NextResponse.json({ error: { code: 'TARGET_NOT_FOUND' } }, { status: 400 });
  } else {
    const ch = await prisma.channel.findUnique({
      where: { id: input.targetId },
      select: { id: true, type: true },
    });
    if (!ch || ch.type !== 'VOICE') {
      return NextResponse.json({ error: { code: 'TARGET_NOT_FOUND' } }, { status: 400 });
    }
  }

  const roomName = roomNameOf(input.kind, input.targetId);
  const durationSec = input.durationMin * 60;
  // 실제 강의실 mesh 부하 시뮬레이션 — 입력 N명이 모두 publisher이면서 동시에 (N-1)명을 구독.
  // lk perf 의 publishers는 서로 auto-subscribe 안 하므로 명시적으로 subscriberCount=N-1 추가.
  // 봇 capacity 사용량 = publisher + subscriber.
  const subscriberCount = Math.max(0, input.publisherCount - 1);

  const job = await prisma.loadtestJob.create({
    data: {
      botId: input.botId,
      kind: input.kind,
      targetId: input.targetId,
      roomName,
      publisherCount: input.publisherCount,
      subscriberCount,
      videoEnabled,
      durationSec,
      status: 'PENDING',
      createdBy: session.user.id,
    },
  });

  try {
    const { pid } = await agentPostJob(
      { id: bot.id, publicIp: bot.publicIp, privateIp: bot.privateIp, agentPort: bot.agentPort },
      secret,
      { id: job.id, roomName, publisherCount: input.publisherCount, subscriberCount, videoEnabled, durationSec },
    );
    const updated = await prisma.loadtestJob.update({
      where: { id: job.id },
      data: { status: 'RUNNING', startedAt: new Date(), agentPid: pid },
    });
    await logAudit({
      userId: session.user.id,
      action: 'loadtest.job.start',
      target: job.id,
      details: { botId: bot.id, roomName, publisherCount: input.publisherCount, subscriberCount },
    }).catch(() => {});
    return NextResponse.json({ job: updated }, { status: 201 });
  } catch (err) {
    const code = err instanceof AgentError ? err.code : 'agent_failed';
    await prisma.loadtestJob.update({
      where: { id: job.id },
      data: { status: 'FAILED', errorMessage: code, endedAt: new Date() },
    });
    const httpStatus = code === 'capacity_exceeded' ? 409 : 502;
    return NextResponse.json({ error: { code } }, { status: httpStatus });
  }
});

export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }
  const statusParam = req.nextUrl.searchParams.get('status') ?? undefined;
  const allowed = new Set(['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'STOPPED']);
  const limit = Math.min(parseInt(req.nextUrl.searchParams.get('limit') ?? '50', 10) || 50, 200);
  const rows = await prisma.loadtestJob.findMany({
    where:
      statusParam && allowed.has(statusParam)
        ? { status: statusParam as 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'STOPPED' }
        : undefined,
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: { bot: { select: { id: true, name: true, publicIp: true } } },
  });
  return NextResponse.json({ jobs: rows });
});
