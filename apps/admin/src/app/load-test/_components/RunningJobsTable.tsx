'use client';
import { useState } from 'react';
import { formatElapsed } from '../_lib';
import { ConfirmDialog } from '@/components/ConfirmDialog';

type Job = { id: string; bot: { id: string; name: string }; roomName: string; publisherCount: number; startedAt: string | null };

export function RunningJobsTable({ jobs, onStop, loading = false, stoppingId = null }: { jobs: Job[]; onStop: (id: string) => Promise<void>; loading?: boolean; stoppingId?: string | null }) {
  const [logOpen, setLogOpen] = useState<string | null>(null);
  const [logText, setLogText] = useState('');
  const [stopTarget, setStopTarget] = useState<Job | null>(null);

  const openLog = async (id: string) => {
    setLogOpen(id);
    const res = await fetch(`/admin/api/v1/admin/loadtest/jobs/${id}/log?tail=300`);
    setLogText(res.ok ? await res.text() : `(로그 가져오기 실패: ${res.status})`);
  };

  return (
    <section>
      <h2 className="text-sm font-semibold text-zinc-400 mb-2">진행 중 {loading ? '' : `(${jobs.length})`}</h2>
      <div className="rounded-xl border border-zinc-800 bg-zinc-900 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="text-xs text-zinc-500 bg-zinc-950">
            <tr><th className="text-left p-3">Bot</th><th className="text-left p-3">Room</th><th className="text-right p-3">N</th><th className="text-right p-3">경과</th><th className="text-right p-3">동작</th></tr>
          </thead>
          <tbody>
            {loading && Array.from({ length: 2 }).map((_, i) => (
              <tr key={`sk-${i}`} className="border-t border-zinc-800 animate-pulse">
                <td className="p-3"><div className="h-4 bg-zinc-800 rounded w-24"></div></td>
                <td className="p-3"><div className="h-4 bg-zinc-800 rounded w-40"></div></td>
                <td className="p-3 text-right"><div className="h-4 bg-zinc-800 rounded w-8 ml-auto"></div></td>
                <td className="p-3 text-right"><div className="h-4 bg-zinc-800 rounded w-12 ml-auto"></div></td>
                <td className="p-3 text-right"><div className="h-4 bg-zinc-800 rounded w-16 ml-auto"></div></td>
              </tr>
            ))}
            {!loading && jobs.length === 0 && <tr><td colSpan={5} className="p-4 text-center text-zinc-600">진행 중 테스트 없음</td></tr>}
            {!loading && jobs.map((j) => {
              const elapsedSec = j.startedAt ? Math.floor((Date.now() - new Date(j.startedAt).getTime()) / 1000) : 0;
              return (
                <tr key={j.id} className="border-t border-zinc-800">
                  <td className="p-3 text-zinc-300">{j.bot.name}</td>
                  <td className="p-3 font-mono text-zinc-300">{j.roomName}</td>
                  <td className="p-3 text-right text-zinc-300">{j.publisherCount}</td>
                  <td className="p-3 text-right font-mono text-zinc-400">{formatElapsed(elapsedSec)}</td>
                  <td className="p-3 text-right space-x-2">
                    <button onClick={() => openLog(j.id)} className="text-xs text-zinc-400 hover:text-zinc-200">로그</button>
                    <button onClick={() => setStopTarget(j)} disabled={stoppingId === j.id} className="text-xs text-red-400 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40">중지</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {logOpen && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-6 z-50" onClick={() => setLogOpen(null)}>
          <div className="bg-zinc-950 border border-zinc-800 rounded-xl max-w-4xl w-full max-h-[80vh] overflow-auto p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-2">
              <div className="text-sm text-zinc-400">로그: {logOpen}</div>
              <button onClick={() => setLogOpen(null)} className="text-zinc-500 hover:text-zinc-200">닫기</button>
            </div>
            <pre className="text-xs text-zinc-300 font-mono whitespace-pre-wrap">{logText}</pre>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={!!stopTarget}
        title="테스트 중지"
        message={stopTarget ? `'${stopTarget.bot.name}' 봇의 부하 테스트(${stopTarget.roomName})를 중지합니다. 계속할까요?` : ''}
        confirmText="중지"
        danger
        onCancel={() => setStopTarget(null)}
        onConfirm={() => {
          if (!stopTarget) return;
          void onStop(stopTarget.id);
          setStopTarget(null);
        }}
      />
    </section>
  );
}
