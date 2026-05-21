'use client';
type Job = { id: string; bot: { id: string; name: string }; roomName: string; publisherCount: number; status: string; startedAt: string | null; endedAt: string | null };
export function RecentJobsTable({ jobs }: { jobs: Job[] }) {
  return <section><h2 className="text-sm font-semibold text-zinc-400 mb-2">최근 완료 ({jobs.length})</h2><div className="text-zinc-600 p-4">(D7에서 구현)</div></section>;
}
