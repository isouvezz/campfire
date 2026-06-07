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
    <div className="mt-1.5 mb-1.5 max-w-md rounded-lg border border-border-strong bg-surface-raised p-3">
      <div className="mb-2 flex items-start gap-1.5 text-foreground-bright">
        <BarChartHorizontalBig size={14} className="mt-0.5 shrink-0 text-orange-600 dark:text-orange-400" />
        {/* 긴 질문(공백 없는 토큰)이 모바일 폭을 넘겨 가로 스크롤 생기던 문제 → min-w-0 + break-words로 줄바꿈. */}
        <span className="min-w-0 break-words text-sm font-semibold">{poll.question}</span>
        {closed && <span className="ml-1 shrink-0 rounded bg-control px-1.5 py-0.5 text-[10px] text-muted-foreground">종료됨</span>}
      </div>
      <div className="space-y-1.5">
        {poll.options.map((o) => {
          const pct = poll.totalVotes > 0 ? Math.round((o.voteCount / poll.totalVotes) * 100) : 0;
          return (
            <button key={o.id} type="button" disabled={closed} onClick={() => void vote(o.id)}
              className={`relative block w-full overflow-hidden rounded-md border px-3 py-1.5 text-left text-sm transition-colors disabled:cursor-default ${o.voted ? 'border-orange-500/50' : 'border-control hover:border-control-strong'}`}
              title={o.voters.map((v) => v.name).join(', ')}>
              <span className="absolute inset-y-0 left-0 bg-orange-500/25 dark:bg-orange-500/15" style={{ width: `${pct}%` }} aria-hidden />
              <span className="relative flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 text-foreground">
                  {o.voted && <Check size={12} className="shrink-0 text-orange-600 dark:text-orange-400" />}
                  <span className="min-w-0 break-words">{o.text}</span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{o.voteCount}표 · {pct}%</span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex items-center justify-between text-[11px] text-subtle-foreground">
        <span>총 {poll.totalVotes}표</span>
        {isCreator && !closed && (
          <button onClick={() => void close()} className="rounded px-2 py-0.5 text-muted-foreground hover:bg-control hover:text-foreground-strong">투표 종료</button>
        )}
      </div>
    </div>
  );
}
