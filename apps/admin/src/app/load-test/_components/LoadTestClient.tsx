'use client';
import { useCallback, useEffect, useState } from 'react';
import { useToast } from '@/components/Toast';
import { BotFleetCard } from './BotFleetCard';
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

  const refetch = useCallback(async () => {
    const [botsRes, runningRes, recentRes] = await Promise.all([
      fetch(`${API}/bots`).then((r) => r.json()),
      fetch(`${API}/jobs?status=RUNNING`).then((r) => r.json()),
      fetch(`${API}/jobs?limit=20`).then((r) => r.json()),
    ]);
    setBots(botsRes.bots ?? []);
    setRunningJobs(runningRes.jobs ?? []);
    setRecentJobs((recentRes.jobs ?? []).filter((j: Job) => j.status !== 'RUNNING' && j.status !== 'PENDING').slice(0, 20));
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [cls, voice] = await Promise.all([
        fetch(`${API}/targets?kind=CLASSROOM`).then((r) => r.json()),
        fetch(`${API}/targets?kind=VOICE`).then((r) => r.json()),
      ]);
      if (!cancelled) setTargets({ CLASSROOM: cls.targets ?? [], VOICE: voice.targets ?? [] });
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
    const res = await fetch(`${API}/jobs/${jobId}`, { method: 'DELETE' });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      toast(`중지 실패: ${body?.error?.code ?? res.status}`, 'error');
    } else {
      toast('중지됨', 'success');
      await refetch();
    }
  }, [refetch, toast]);

  return (
    <div className="space-y-6">
      <section>
        <h2 className="text-sm font-semibold text-zinc-400 mb-2">봇 현황</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {bots.map((b) => (
            <BotFleetCard key={b.id} bot={b} selected={false} onSelect={() => {}} />
          ))}
        </div>
      </section>

      <NewTestForm bots={bots} targetsByKind={targets} onSubmit={handleSubmit} submitting={submitting} />

      <RunningJobsTable jobs={runningJobs} onStop={handleStop} />
      <RecentJobsTable jobs={recentJobs} />
    </div>
  );
}
