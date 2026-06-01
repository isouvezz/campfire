'use client';
import { useState } from 'react';
import { BarChartHorizontalBig, Check } from 'lucide-react';
import type { PollDto } from '@campfire/shared';
import { useToast } from '@/components/ui/Toast';

interface Props { poll: PollDto; currentUserId: string | null; }

export function PollCard({ poll: initial, currentUserId }: Props) {
  const { toast } = useToast();
  const [poll, setPoll] = useState(initial);
  const closed = poll.closedAt != null;
  const isCreator = currentUserId != null && poll.createdById === currentUserId;

  async function vote(optionId: string) {
    if (closed) return;
    const res = await fetch(`/api/v1/polls/${poll.id}/vote`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ optionId }),
    });
    if (res.ok) { const j = await res.json(); if (j?.data?.poll) setPoll(j.data.poll); }
    else toast('투표 실패', 'error');
  }
  async function close() {
    const res = await fetch(`/api/v1/polls/${poll.id}/close`, { method: 'POST' });
    if (res.ok) { const j = await res.json(); if (j?.data?.poll) setPoll(j.data.poll); }
    else toast('종료 실패', 'error');
  }

  return (
    <div className="mt-1.5 mb-1.5 max-w-md rounded-lg border border-[#202225] bg-[#2b2d31] p-3">
      <div className="mb-2 flex items-center gap-1.5 text-zinc-200">
        <BarChartHorizontalBig size={14} className="text-orange-400" />
        <span className="text-sm font-semibold">{poll.question}</span>
        {closed && <span className="ml-1 rounded bg-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-400">종료됨</span>}
      </div>
      <div className="space-y-1.5">
        {poll.options.map((o) => {
          const pct = poll.totalVotes > 0 ? Math.round((o.voteCount / poll.totalVotes) * 100) : 0;
          return (
            <button key={o.id} type="button" disabled={closed} onClick={() => void vote(o.id)}
              className={`relative block w-full overflow-hidden rounded-md border px-3 py-1.5 text-left text-sm transition-colors disabled:cursor-default ${o.voted ? 'border-orange-500/50' : 'border-zinc-700 hover:border-zinc-600'}`}
              title={o.voters.map((v) => v.name).join(', ')}>
              <span className="absolute inset-y-0 left-0 bg-orange-500/15" style={{ width: `${pct}%` }} aria-hidden />
              <span className="relative flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-zinc-100">
                  {o.voted && <Check size={12} className="text-orange-400" />}
                  {o.text}
                </span>
                <span className="text-xs text-zinc-400">{o.voteCount}표 · {pct}%</span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-500">
        <span>총 {poll.totalVotes}표</span>
        {isCreator && !closed && (
          <button onClick={() => void close()} className="rounded px-2 py-0.5 text-zinc-400 hover:bg-zinc-700 hover:text-white">투표 종료</button>
        )}
      </div>
    </div>
  );
}
