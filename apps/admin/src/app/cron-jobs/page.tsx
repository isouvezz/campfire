'use client';

import { useCallback, useEffect, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { Breadcrumb } from '@/components/Breadcrumb';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { PlayCircle, RefreshCcw, History, AlertTriangle } from 'lucide-react';
import Link from 'next/link';

interface LastRun {
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  status: 'RUNNING' | 'SUCCESS' | 'FAILED' | 'SKIPPED';
  errorMessage: string | null;
  triggeredBy: string;
}

interface CronJob {
  name: string;
  expression: string;
  description: string | null;
  enabled: boolean;
  timezone: string;
  nextRunAt: string | null;
  lastRun: LastRun | null;
}

const STATUS_BADGE: Record<LastRun['status'], { text: string; cls: string }> = {
  RUNNING: { text: '실행 중', cls: 'bg-blue-900/40 text-blue-300' },
  SUCCESS: { text: '성공', cls: 'bg-green-900/40 text-green-300' },
  FAILED: { text: '실패', cls: 'bg-red-900/40 text-red-300' },
  SKIPPED: { text: '건너뜀', cls: 'bg-amber-900/40 text-amber-300' },
};

function isDestructive(name: string): boolean {
  return /cleanup|delete|prune/i.test(name);
}

function formatRelative(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 0) {
    const future = Math.abs(ms);
    if (future < 60_000) return `${Math.round(future / 1000)}초 후`;
    if (future < 3600_000) return `${Math.round(future / 60_000)}분 후`;
    if (future < 86_400_000) return `${Math.round(future / 3600_000)}시간 후`;
    return new Date(iso).toLocaleString('ko-KR');
  }
  if (ms < 60_000) return `${Math.round(ms / 1000)}초 전`;
  if (ms < 3600_000) return `${Math.round(ms / 60_000)}분 전`;
  if (ms < 86_400_000) return `${Math.round(ms / 3600_000)}시간 전`;
  return new Date(iso).toLocaleString('ko-KR');
}

export default function CronJobsPage() {
  const [jobs, setJobs] = useState<CronJob[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [toggleTarget, setToggleTarget] = useState<{ job: CronJob; nextEnabled: boolean } | null>(null);
  const [triggerTarget, setTriggerTarget] = useState<CronJob | null>(null);
  const [submittingName, setSubmittingName] = useState<string | null>(null);
  const { toast } = useToast();

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/v1/admin/cron-jobs');
      if (!res.ok) throw new Error('load failed');
      const json = await res.json() as { data: CronJob[] };
      setJobs(json.data);
    } catch {
      toast('로드 실패', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  async function applyToggle(job: CronJob, nextEnabled: boolean): Promise<void> {
    setSubmittingName(job.name);
    try {
      const res = await fetch(`/api/v1/admin/cron-jobs/${encodeURIComponent(job.name)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      if (!res.ok) throw new Error('toggle failed');
      toast(nextEnabled ? '활성화됨' : '비활성화됨', 'success');
      await load();
    } catch {
      toast('변경 실패', 'error');
    } finally {
      setSubmittingName(null);
    }
  }

  async function applyTrigger(job: CronJob): Promise<void> {
    setSubmittingName(job.name);
    try {
      const res = await fetch(`/api/v1/admin/cron-jobs/${encodeURIComponent(job.name)}/trigger`, { method: 'POST' });
      if (!res.ok) throw new Error('trigger failed');
      toast('수동 실행 trigger됨', 'success');
      // 결과는 다음 refresh에 반영
      setTimeout(() => { void load(); }, 1500);
    } catch {
      toast('실행 실패', 'error');
    } finally {
      setSubmittingName(null);
    }
  }

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="cron-jobs" />
      <main className="flex-1 p-8">
        <Breadcrumb items={[{ label: '대시보드', href: '/' }, { label: 'Cron 관리' }]} />
        <div className="mb-6 flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">Cron 관리</h1>
            <p className="mt-1 text-sm text-zinc-500">등록된 cron job 목록 — 수동 실행 / 활성화 토글 / 실행 history</p>
          </div>
          <button
            onClick={() => { void load(); }}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
            disabled={isLoading}
          >
            <RefreshCcw size={14} className={isLoading ? 'animate-spin' : ''} />
            새로고침
          </button>
        </div>

        <div className="overflow-x-auto rounded-lg border border-zinc-800">
          <table className="w-full text-sm">
            <thead className="bg-zinc-900 text-xs uppercase tracking-wide text-zinc-500">
              <tr>
                <th className="px-4 py-3 text-left">이름</th>
                <th className="px-4 py-3 text-left">설명</th>
                <th className="px-4 py-3 text-left">표현식</th>
                <th className="px-4 py-3 text-left">다음 실행</th>
                <th className="px-4 py-3 text-left">마지막 실행</th>
                <th className="px-4 py-3 text-left">활성</th>
                <th className="px-4 py-3 text-right">액션</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              {jobs.length === 0 && !isLoading && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-zinc-500">
                    등록된 cron이 없습니다 (apps/api 재시작 후 표시됨)
                  </td>
                </tr>
              )}
              {jobs.map((j) => {
                const last = j.lastRun;
                const lastBadge = last ? STATUS_BADGE[last.status] : null;
                return (
                  <tr key={j.name} className={`hover:bg-zinc-900/50 ${!j.enabled ? 'opacity-60' : ''}`}>
                    <td className="px-4 py-3 font-mono text-xs text-white">{j.name}</td>
                    <td className="px-4 py-3 text-xs text-zinc-400">{j.description ?? '—'}</td>
                    <td className="px-4 py-3 font-mono text-xs text-zinc-400">{j.expression}<span className="ml-1 text-[10px] text-zinc-600">({j.timezone})</span></td>
                    <td className="px-4 py-3 text-xs text-zinc-400">{j.nextRunAt ? formatRelative(j.nextRunAt) : '—'}</td>
                    <td className="px-4 py-3 text-xs">
                      {lastBadge ? (
                        <div className="flex flex-col gap-0.5">
                          <span className={`inline-block w-fit rounded px-1.5 py-0.5 text-[10px] ${lastBadge.cls}`}>
                            {lastBadge.text}
                            {last?.triggeredBy === 'MANUAL' ? ' (수동)' : ''}
                          </span>
                          <span className="text-[10px] text-zinc-500">
                            {last?.startedAt ? formatRelative(last.startedAt) : ''}
                            {last?.durationMs != null ? ` · ${last.durationMs}ms` : ''}
                          </span>
                          {last?.errorMessage && (
                            <span className="truncate text-[10px] text-red-400" title={last.errorMessage}>
                              {last.errorMessage}
                            </span>
                          )}
                        </div>
                      ) : <span className="text-zinc-600">미실행</span>}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setToggleTarget({ job: j, nextEnabled: !j.enabled })}
                        disabled={submittingName === j.name}
                        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-0 p-0 transition-colors focus:outline-none focus:ring-2 focus:ring-orange-500/40 disabled:cursor-not-allowed disabled:opacity-40 ${j.enabled ? 'bg-green-600' : 'bg-zinc-600'}`}
                        aria-label={j.enabled ? '비활성화' : '활성화'}
                        aria-pressed={j.enabled}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${j.enabled ? 'translate-x-[18px]' : 'translate-x-0.5'}`}
                        />
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => setTriggerTarget(j)}
                          disabled={submittingName === j.name}
                          className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-orange-400 disabled:cursor-not-allowed disabled:opacity-40"
                          title="수동 실행"
                        >
                          <PlayCircle size={14} />
                        </button>
                        <Link
                          href={`/cron-jobs/${encodeURIComponent(j.name)}`}
                          className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-blue-400"
                          title="실행 history"
                        >
                          <History size={14} />
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {jobs.some((j) => !j.enabled) && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-700/40 bg-amber-900/20 p-3 text-xs text-amber-300">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            <span>비활성화된 cron이 있습니다. 다음 실행 시 자동 SKIPPED 됩니다. 임시 중단이 의도된 게 아니면 다시 활성화해주세요.</span>
          </div>
        )}

        {/* Toggle confirm */}
        <ConfirmDialog
          isOpen={!!toggleTarget}
          title={toggleTarget?.nextEnabled ? 'Cron 활성화' : 'Cron 비활성화'}
          message={toggleTarget
            ? (toggleTarget.nextEnabled
              ? `'${toggleTarget.job.name}' cron을 다시 활성화합니다. 다음 실행 시각부터 정상 실행됩니다.`
              : `'${toggleTarget.job.name}' cron을 비활성화합니다. 다음 실행 시각에 자동 SKIPPED 됩니다. 임시 점검 외에는 사용하지 마세요.`)
            : ''}
          confirmText={toggleTarget?.nextEnabled ? '활성화' : '비활성화'}
          danger={!toggleTarget?.nextEnabled}
          onCancel={() => setToggleTarget(null)}
          onConfirm={() => {
            if (!toggleTarget) return;
            void applyToggle(toggleTarget.job, toggleTarget.nextEnabled);
            setToggleTarget(null);
          }}
        />

        {/* Trigger confirm */}
        <ConfirmDialog
          isOpen={!!triggerTarget}
          title="수동 실행"
          message={triggerTarget
            ? (isDestructive(triggerTarget.name)
              ? `⚠ '${triggerTarget.name}' cron을 지금 즉시 실행합니다. 이 cron은 데이터 정리/삭제 작업이므로 실행 결과를 되돌릴 수 없습니다. 정말 진행할까요?`
              : `'${triggerTarget.name}' cron을 지금 즉시 실행합니다.`)
            : ''}
          confirmText="실행"
          danger={triggerTarget ? isDestructive(triggerTarget.name) : false}
          onCancel={() => setTriggerTarget(null)}
          onConfirm={() => {
            if (!triggerTarget) return;
            void applyTrigger(triggerTarget);
            setTriggerTarget(null);
          }}
        />
      </main>
    </div>
  );
}
