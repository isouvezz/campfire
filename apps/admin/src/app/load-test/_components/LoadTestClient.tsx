'use client';
import { useCallback, useEffect, useState } from 'react';
import { useToast } from '@/components/Toast';
import { BotFleetCard, BotFleetCardSkeleton } from './BotFleetCard';
import { NewTestForm } from './NewTestForm';
import { RunningJobsTable } from './RunningJobsTable';
import { RecentJobsTable } from './RecentJobsTable';
import type { Kind } from '../_lib';

type Bot = {
  id: string; name: string; publicIp: string; capacityMax: number; enabled: boolean;
  online: boolean; remainingCapacity: number;
  runningJobs: Array<{ id: string; roomName: string; publisherCount: number; elapsedSec: number; startedAt: string }>;
  offlineReason?: string;
};
type Target = { id: string; name: string };
type Job = { id: string; botId: string; kind: Kind; roomName: string; publisherCount: number; status: string; startedAt: string | null; endedAt: string | null; createdAt: string; bot: { id: string; name: string } };

const POLL_MS = 5000;
// admin app은 basePath '/admin'으로 마운트되어, 클라이언트 fetch 시 prefix를 명시해야 함.
// (next.config.js의 basePath는 window.fetch에 자동 적용되지 않음.)
const API = '/admin/api/v1/admin/loadtest';

export function LoadTestClient() {
  const { toast } = useToast();
  const [bots, setBots] = useState<Bot[]>([]);
  const [targets, setTargets] = useState<Record<Kind, Target[]>>({ CLASSROOM: [], VOICE: [] });
  const [runningJobs, setRunningJobs] = useState<Job[]>([]);
  const [recentJobs, setRecentJobs] = useState<Job[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [stoppingId, setStoppingId] = useState<string | null>(null);
  // 초기 로드 상태 — 각 데이터 소스의 첫 응답이 도착했는지. 이후 polling은 skeleton 없이 silent 갱신.
  const [loaded, setLoaded] = useState({ bots: false, targets: false, jobs: false });

  const refetch = useCallback(async () => {
    const [botsRes, runningRes, recentRes] = await Promise.all([
      fetch(`${API}/bots`).then((r) => r.json()),
      fetch(`${API}/jobs?status=RUNNING`).then((r) => r.json()),
      fetch(`${API}/jobs?limit=20`).then((r) => r.json()),
    ]);
    setBots(botsRes.bots ?? []);
    setRunningJobs(runningRes.jobs ?? []);
    setRecentJobs((recentRes.jobs ?? []).filter((j: Job) => j.status !== 'RUNNING' && j.status !== 'PENDING').slice(0, 20));
    setLoaded((prev) => ({ ...prev, bots: true, jobs: true }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [cls, voice] = await Promise.all([
        fetch(`${API}/targets?kind=CLASSROOM`).then((r) => r.json()),
        fetch(`${API}/targets?kind=VOICE`).then((r) => r.json()),
      ]);
      if (!cancelled) {
        setTargets({ CLASSROOM: cls.targets ?? [], VOICE: voice.targets ?? [] });
        setLoaded((prev) => ({ ...prev, targets: true }));
      }
    })();
    refetch();
    const t = setInterval(refetch, POLL_MS);
    return () => { cancelled = true; clearInterval(t); };
  }, [refetch]);

  const handleSubmit = useCallback(async (input: { botId: string; kind: Kind; targetId: string; publisherCount: number; videoEnabled: boolean; durationMin: number }) => {
    setSubmitting(true);
    try {
      const res = await fetch(`${API}/jobs`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
      });
      const body = await res.json();
      if (!res.ok) {
        toast(`실패: ${body?.error?.code ?? res.status}`, 'error');
      } else {
        toast(`테스트 시작: ${body.job.roomName}`, 'success');
        await refetch();
      }
    } finally {
      setSubmitting(false);
    }
  }, [refetch, toast]);

  const handleStop = useCallback(async (jobId: string) => {
    setStoppingId(jobId);
    try {
      const res = await fetch(`${API}/jobs/${jobId}`, { method: 'DELETE' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        toast(`중지 실패: ${body?.error?.code ?? res.status}`, 'error');
      } else {
        toast('중지됨', 'success');
        await refetch();
      }
    } finally {
      setStoppingId(null);
    }
  }, [refetch, toast]);

  const allOffline = loaded.bots && bots.length > 0 && bots.every((b) => !b.online);

  return (
    <div className="space-y-6">
      <section>
        <h2 className="text-sm font-semibold text-zinc-400 mb-2">봇 현황 {loaded.bots ? `(${bots.filter((b) => b.online).length} online / ${bots.length})` : ''}</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {!loaded.bots && Array.from({ length: 4 }).map((_, i) => <BotFleetCardSkeleton key={`sk-bot-${i}`} />)}
          {loaded.bots && bots.map((b) => (
            <BotFleetCard key={b.id} bot={b} selected={false} onSelect={() => {}} />
          ))}
        </div>
        {allOffline && (
          <div className="mt-3 rounded-lg border border-amber-700/40 bg-amber-900/10 px-4 py-3 text-xs text-amber-300">
            모든 봇이 offline 상태입니다. 각 generator VM에 <code className="font-mono">loadtest-agent</code>를 배포해야 실제 부하 테스트를 트리거할 수 있습니다.
            배포 절차: <code className="font-mono">infra/loadtest/agent/README.md</code> §1~5 참조.
          </div>
        )}
      </section>

      <NewTestForm
        bots={bots}
        targetsByKind={targets}
        onSubmit={handleSubmit}
        submitting={submitting}
        loadingBots={!loaded.bots}
        loadingTargets={!loaded.targets}
      />

      <RunningJobsTable jobs={runningJobs} onStop={handleStop} loading={!loaded.jobs} stoppingId={stoppingId} />
      <RecentJobsTable jobs={recentJobs} loading={!loaded.jobs} />
    </div>
  );
}
