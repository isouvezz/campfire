'use client';

import { useEffect, useState } from 'react';
import { MonitorClipModal } from './MonitorClipModal';

interface ClipRow {
  id: string;
  userId: string;
  userName: string;
  requestedByName: string;
  status: 'PENDING' | 'READY' | 'CAMERA_OFF' | 'FAILED';
  requestedAt: string;
  durationMs: number | null;
}

const STATUS_LABEL: Record<ClipRow['status'], string> = {
  PENDING: '대기 중', READY: '재생 가능', CAMERA_OFF: '카메라 꺼짐', FAILED: '실패',
};

function todayKstYmd(): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

interface MonitorClipListProps { classId: string }

export function MonitorClipList({ classId }: MonitorClipListProps) {
  const [date, setDate] = useState<string>(todayKstYmd());
  const [clips, setClips] = useState<ClipRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<{ id: string; status: ClipRow['status']; userName: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/v1/classes/${classId}/monitor-clips?date=${date}`)
      .then((r) => r.ok ? r.json() : { data: { clips: [] } })
      .then((j: { data: { clips: ClipRow[] } }) => { if (!cancelled) setClips(j.data.clips); })
      .catch(() => { if (!cancelled) setClips([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [classId, date]);

  return (
    <div className="flex h-full flex-col p-3">
      <div className="mb-3 flex items-center gap-2">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
          className="rounded-md border border-border-strong bg-surface-raised px-2 py-1 text-sm" />
        <span className="text-xs text-muted-foreground">{clips.length}건</span>
      </div>
      {loading ? (
        <p className="py-8 text-center text-sm text-subtle-foreground">불러오는 중…</p>
      ) : clips.length === 0 ? (
        <p className="py-8 text-center text-sm text-subtle-foreground">이 날짜의 모니터 클립이 없습니다.</p>
      ) : (
        <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto">
          {clips.map((c) => (
            <li key={c.id}>
              <button
                disabled={c.status !== 'READY'}
                onClick={() => setOpen({ id: c.id, status: c.status, userName: c.userName })}
                className="flex w-full items-center justify-between rounded-md border border-border-strong px-3 py-2 text-left text-sm transition-colors hover:bg-hover disabled:cursor-default disabled:opacity-60"
              >
                <span className="font-medium text-foreground-strong">{c.userName}</span>
                <span className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span>{new Date(c.requestedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}</span>
                  <span>요청: {c.requestedByName}</span>
                  <span>{STATUS_LABEL[c.status]}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <MonitorClipModal requestId={open.id} status={open.status === 'READY' ? 'READY' : (open.status === 'CAMERA_OFF' ? 'CAMERA_OFF' : 'FAILED')}
          userName={open.userName} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}
