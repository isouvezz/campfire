'use client';

type Job = { id: string; bot: { id: string; name: string }; roomName: string; publisherCount: number; status: string; startedAt: string | null; endedAt: string | null };

export function RecentJobsTable({ jobs, loading = false }: { jobs: Job[]; loading?: boolean }) {
  return (
    <section>
      <h2 className="text-sm font-semibold text-zinc-400 mb-2">최근 완료 {loading ? '' : `(${jobs.length})`}</h2>
      <div className="rounded-xl border border-zinc-800 bg-zinc-900 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="text-xs text-zinc-500 bg-zinc-950">
            <tr>
              <th className="text-left p-3">Bot</th>
              <th className="text-left p-3">Room</th>
              <th className="text-right p-3">N</th>
              <th className="text-left p-3">시작</th>
              <th className="text-left p-3">종료</th>
              <th className="text-left p-3">상태</th>
            </tr>
          </thead>
          <tbody>
            {loading && Array.from({ length: 3 }).map((_, i) => (
              <tr key={`sk-${i}`} className="border-t border-zinc-800 animate-pulse">
                <td className="p-3"><div className="h-4 bg-zinc-800 rounded w-24"></div></td>
                <td className="p-3"><div className="h-4 bg-zinc-800 rounded w-40"></div></td>
                <td className="p-3 text-right"><div className="h-4 bg-zinc-800 rounded w-8 ml-auto"></div></td>
                <td className="p-3"><div className="h-4 bg-zinc-800 rounded w-16"></div></td>
                <td className="p-3"><div className="h-4 bg-zinc-800 rounded w-16"></div></td>
                <td className="p-3"><div className="h-4 bg-zinc-800 rounded w-20"></div></td>
              </tr>
            ))}
            {!loading && jobs.length === 0 && <tr><td colSpan={6} className="p-4 text-center text-zinc-600">최근 완료된 테스트 없음</td></tr>}
            {!loading && jobs.map((j) => (
              <tr key={j.id} className="border-t border-zinc-800">
                <td className="p-3 text-zinc-300">{j.bot.name}</td>
                <td className="p-3 font-mono text-zinc-300">{j.roomName}</td>
                <td className="p-3 text-right text-zinc-300">{j.publisherCount}</td>
                <td className="p-3 text-zinc-400 text-xs">{j.startedAt ? new Date(j.startedAt).toLocaleTimeString('ko-KR') : '-'}</td>
                <td className="p-3 text-zinc-400 text-xs">{j.endedAt ? new Date(j.endedAt).toLocaleTimeString('ko-KR') : '-'}</td>
                <td className="p-3"><StatusBadge status={j.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function StatusBadge({ status }: { status: string }) {
  const cls = status === 'COMPLETED' ? 'text-emerald-400 bg-emerald-500/10'
    : status === 'FAILED' ? 'text-red-400 bg-red-500/10'
    : status === 'STOPPED' ? 'text-zinc-400 bg-zinc-500/10'
    : 'text-orange-400 bg-orange-500/10';
  return <span className={`px-2 py-0.5 rounded text-xs ${cls}`}>{status}</span>;
}
