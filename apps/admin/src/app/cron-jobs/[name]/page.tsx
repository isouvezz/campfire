'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { AdminSidebar } from '@/components/AdminSidebar';
import { Breadcrumb } from '@/components/Breadcrumb';
import { useToast } from '@/components/Toast';
import { RefreshCcw } from 'lucide-react';
import Link from 'next/link';

interface CronJobRun {
  id: string;
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  status: 'RUNNING' | 'SUCCESS' | 'FAILED' | 'SKIPPED';
  errorMessage: string | null;
  resultJson: string | null;
  triggeredBy: string;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)} s`;
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

const STATUS_BADGE: Record<CronJobRun['status'], { text: string; cls: string }> = {
  RUNNING: { text: '실행 중', cls: 'bg-blue-900/40 text-blue-300' },
  SUCCESS: { text: '성공', cls: 'bg-green-900/40 text-green-300' },
  FAILED: { text: '실패', cls: 'bg-red-900/40 text-red-300' },
  SKIPPED: { text: '건너뜀', cls: 'bg-amber-900/40 text-amber-300' },
};

export default function CronJobDetailPage() {
  const params = useParams<{ name: string }>();
  const name = decodeURIComponent(params.name ?? '');
  const [runs, setRuns] = useState<CronJobRun[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { toast } = useToast();

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`/admin/api/v1/admin/cron-jobs/${encodeURIComponent(name)}/runs?limit=200`);
      if (!res.ok) throw new Error('load failed');
      const json = await res.json() as { data: CronJobRun[] };
      setRuns(json.data);
    } catch {
      toast('로드 실패', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [name, toast]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="cron-jobs" />
      <main className="flex-1 p-8">
        <Breadcrumb items={[
          { label: '대시보드', href: '/' },
          { label: 'Cron 관리', href: '/cron-jobs' },
          { label: name },
        ]} />
        <div className="mb-6 flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">{name}</h1>
            <p className="mt-1 text-sm text-zinc-500">최근 실행 history (최대 200건)</p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/cron-jobs"
              className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
            >
              목록으로
            </Link>
            <button
              onClick={() => { void load(); }}
              className="flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
              disabled={isLoading}
            >
              <RefreshCcw size={14} className={isLoading ? 'animate-spin' : ''} />
              새로고침
            </button>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-zinc-800">
          <table className="w-full text-sm">
            <thead className="bg-zinc-900 text-xs uppercase tracking-wide text-zinc-500">
              <tr>
                <th className="px-4 py-3 text-left">시작 시각 (KST)</th>
                <th className="px-4 py-3 text-left">상태</th>
                <th className="px-4 py-3 text-left">트리거</th>
                <th className="px-4 py-3 text-left">소요</th>
                <th className="px-4 py-3 text-left">결과 / 에러</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              {isLoading && runs.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-zinc-500">
                    <span className="inline-block h-4 w-48 animate-pulse rounded bg-zinc-800" />
                  </td>
                </tr>
              )}
              {!isLoading && runs.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-zinc-500">
                    실행 history가 없습니다
                  </td>
                </tr>
              )}
              {runs.map((r) => {
                const badge = STATUS_BADGE[r.status];
                return (
                  <tr key={r.id} className="hover:bg-zinc-900/50">
                    <td className="px-4 py-3 font-mono text-xs text-zinc-300">
                      {new Date(r.startedAt).toLocaleString('ko-KR')}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded px-2 py-0.5 text-[11px] ${badge.cls}`}>{badge.text}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-400">{r.triggeredBy}</td>
                    <td className="px-4 py-3 text-xs text-zinc-400">{r.durationMs != null ? formatDuration(r.durationMs) : '—'}</td>
                    <td className="px-4 py-3 text-xs">
                      {r.errorMessage && <div className="text-red-400 break-all">{r.errorMessage}</div>}
                      {r.resultJson && <div className="font-mono text-zinc-500 break-all">{r.resultJson}</div>}
                      {!r.errorMessage && !r.resultJson && <span className="text-zinc-600">—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
}
