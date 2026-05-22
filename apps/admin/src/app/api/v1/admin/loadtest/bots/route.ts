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
  // 봇별 agent 상태 수집 (병렬). 각 봇 응답을 받은 후, 봇이 online이면
  // DB의 RUNNING jobs와 agent의 runningJobs를 대조해서 stale (agent에 없는) job을 자동 COMPLETED 처리.
  // 원인: agent는 자식 프로세스 종료 시 메모리 registry만 정리하고 DB는 안 건드림.
  //       admin이 polling 중에 같이 동기화해야 진행 중 목록이 정확히 빠짐.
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
        // stale RUNNING 정리: 봇 online + DB에 RUNNING으로 남아있지만 agent에 없는 job → COMPLETED
        const aliveIds = new Set(status.runningJobs.map((j) => j.id));
        const dbRunning = await prisma.loadtestJob.findMany({
          where: { botId: b.id, status: 'RUNNING' },
          select: { id: true, startedAt: true, durationSec: true },
        });
        const stale = dbRunning.filter((j) => !aliveIds.has(j.id));
        if (stale.length > 0) {
          // duration이 만료된 케이스는 COMPLETED, 아니면 FAILED (예외 종료 추정)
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
