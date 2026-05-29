import cron, { type ScheduledTask } from 'node-cron';
import { CronJobRunStatus } from '@prisma/client';
import { prisma } from './prisma.js';
import { cronRunCounter } from './metrics.js';

/**
 * 통합 cron 등록 helper.
 * - mount 시 CronJob row upsert (메타: expression, description, timezone)
 * - cron tick마다 enable check → CronJobRun row 생성 → fn 실행 → row 마무리
 * - 수동 trigger는 별도 executeCron 호출 (triggeredBy=MANUAL)
 *
 * spec: docs/superpowers/specs/2026-05-20-cron-admin.md
 */

export interface CronOptions {
  /** 고유 이름 (PK). 표시·trigger·toggle 키로 사용. */
  name: string;
  /** node-cron expression. */
  expression: string;
  /** 운영자 UI 표시용 한국어 설명. */
  description?: string;
  /** default 'Asia/Seoul'. */
  timezone?: string;
  /**
   * 실행 본체. 결과 객체를 return하면 resultJson(최대 1000자)에 저장.
   * 예외는 자동 catch → status=FAILED + errorMessage.
   */
  fn: () => Promise<unknown> | unknown;
}

/** registry — name → fn 매핑. 수동 trigger 시 lookup. */
const registry = new Map<string, () => Promise<unknown> | unknown>();
const tasks = new Map<string, ScheduledTask>();

const RESULT_MAX_LEN = 1000;
const ERROR_MAX_LEN = 1000;

export async function registerCron(opts: CronOptions): Promise<ScheduledTask> {
  const tz = opts.timezone ?? 'Asia/Seoul';

  await prisma.cronJob.upsert({
    where: { name: opts.name },
    create: {
      name: opts.name,
      expression: opts.expression,
      description: opts.description ?? null,
      timezone: tz,
    },
    update: {
      expression: opts.expression,
      description: opts.description ?? null,
      timezone: tz,
    },
  });

  registry.set(opts.name, opts.fn);

  const task = cron.schedule(opts.expression, () => {
    void executeCron(opts.name, 'CRON');
  }, { timezone: tz });
  tasks.set(opts.name, task);
  return task;
}

/** registered cron의 본체 fn을 실행 + DB row 기록. 수동 trigger도 이걸 호출 (triggeredBy='MANUAL'). */
export async function executeCron(name: string, triggeredBy: 'CRON' | 'MANUAL'): Promise<void> {
  const fn = registry.get(name);
  if (!fn) {
    console.warn(`[cron-registry] executeCron called for unknown name=${name}`);
    return;
  }

  const job = await prisma.cronJob.findUnique({ where: { name }, select: { enabled: true } });
  const startedAt = new Date();

  if (!job?.enabled) {
    await prisma.cronJobRun.create({
      data: {
        jobName: name, startedAt, endedAt: startedAt, durationMs: 0,
        status: CronJobRunStatus.SKIPPED, triggeredBy,
      },
    });
    cronRunCounter.inc({ cron_job: name, status: 'SKIPPED' });
    return;
  }

  const run = await prisma.cronJobRun.create({
    data: { jobName: name, startedAt, status: CronJobRunStatus.RUNNING, triggeredBy },
  });

  try {
    const result = await fn();
    cronRunCounter.inc({ cron_job: name, status: 'SUCCESS' });
    const endedAt = new Date();
    try {
      await prisma.cronJobRun.update({
        where: { id: run.id },
        data: {
          endedAt,
          durationMs: endedAt.getTime() - startedAt.getTime(),
          status: CronJobRunStatus.SUCCESS,
          resultJson: result !== undefined ? JSON.stringify(result).slice(0, RESULT_MAX_LEN) : null,
        },
      });
    } catch (updateErr) {
      console.error('[cron-registry] failed to update run status to SUCCESS', updateErr);
    }
  } catch (err) {
    cronRunCounter.inc({ cron_job: name, status: 'FAILED' });
    const endedAt = new Date();
    const msg = err instanceof Error ? err.message : String(err);
    try {
      await prisma.cronJobRun.update({
        where: { id: run.id },
        data: {
          endedAt,
          durationMs: endedAt.getTime() - startedAt.getTime(),
          status: CronJobRunStatus.FAILED,
          errorMessage: msg.slice(0, ERROR_MAX_LEN),
        },
      });
    } catch (updateErr) {
      console.error('[cron-registry] failed to update run status to FAILED', updateErr);
    }
  }
}

/** 동적 cron(예: auto-messages) 변경 시 unregister. */
export async function unregisterCron(name: string): Promise<void> {
  const task = tasks.get(name);
  if (task) {
    task.stop();
    tasks.delete(name);
  }
  registry.delete(name);
}

/** graceful shutdown용 — 등록된 모든 node-cron task 정지(종료 중 tick 발화 방지). registry fn은 보존. */
export function stopAllCronTasks(): void {
  for (const task of tasks.values()) task.stop();
}

/** 테스트용 — registry 초기화. */
export function _resetCronRegistry(): void {
  for (const task of tasks.values()) task.stop();
  tasks.clear();
  registry.clear();
}
