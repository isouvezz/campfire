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
  // 봇별 agent 상태 수집 (병렬). admin은 publisher 기준 capacity만 표시·차감.
  // - bot.capacityMax (DB, 350) = publisher 입력 한도. 사용자에게 보이는 "잔여 N/350"의 의미.
  // - agent.runningJobs는 alive 여부 + stale 정리 용도로만 사용. agent 측 remainingCapacity는 무시.
  // - 백그라운드 subscriberCount(= publisher - 1)는 봇 자체 자원 보호용 (agent CAPACITY_MAX=700)으로만 의미.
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
        // stale RUNNING 정리: 봇 online + DB에 RUNNING으로 남아있지만 agent에 없는 job → COMPLETED/FAILED
        // 원인: agent는 자식 프로세스 종료 시 메모리 registry만 정리하고 DB는 안 건드림.
        const aliveIds = new Set(status.runningJobs.map((j) => j.id));
        const dbRunning = await prisma.loadtestJob.findMany({
          where: { botId: b.id, status: 'RUNNING' },
          select: { id: true, startedAt: true, durationSec: true, publisherCount: true },
        });
        const stale = dbRunning.filter((j) => !aliveIds.has(j.id));
        if (stale.length > 0) {
          const now = new Date();
          await Promise.all(stale.map((j) => {
            const elapsed = j.startedAt ? (now.getTime() - j.startedAt.getTime()) / 1000 : Infinity;
            const naturalEnd = elapsed >= j.durationSec - 5; // 5초 margin
            return prisma.loadtestJob.update({
              where: { id: j.id },
              data: {
                status: naturalEnd ? 'COMPLETED' : 'FAILED',
                endedAt: now,
                errorMessage: naturalEnd ? null : 'agent_terminated_unexpectedly',
              },
            });
          }));
        }
        // remainingCapacity = bot.capacityMax - sum(alive RUNNING jobs의 publisherCount)
        // stale 정리 직후라 살아있는 publisher 합산이 정확함.
        const aliveRunning = dbRunning.filter((j) => aliveIds.has(j.id));
        const usedPublishers = aliveRunning.reduce((s, j) => s + j.publisherCount, 0);
        const remainingCapacity = b.capacityMax - usedPublishers;
        return {
          ...b,
          online: true,
          remainingCapacity,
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
