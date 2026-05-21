'use client';
type Job = { id: string; bot: { id: string; name: string }; roomName: string; publisherCount: number; startedAt: string | null };
export function RunningJobsTable({ jobs, onStop: _onStop }: { jobs: Job[]; onStop: (id: string) => Promise<void> }) {
  return <section><h2 className="text-sm font-semibold text-zinc-400 mb-2">진행 중 ({jobs.length})</h2><div className="text-zinc-600 p-4">(D6에서 구현)</div></section>;
}
