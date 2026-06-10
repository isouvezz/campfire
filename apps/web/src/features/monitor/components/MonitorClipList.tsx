'use client';

import { useEffect, useMemo, useState } from 'react';
import { Play } from 'lucide-react';
import { MonitorClipModal } from './MonitorClipModal';

type ClipStatus = 'PENDING' | 'READY' | 'CAMERA_OFF' | 'FAILED';

interface ClipRow {
  id: string;
  userId: string;
  userName: string;
  requestedByName: string;
  status: ClipStatus;
  requestedAt: string;
  durationMs: number | null;
}

const STATUS_TEXT: Record<ClipStatus, string> = {
  READY: '재생 가능', PENDING: '대기 중', CAMERA_OFF: '📷 카메라 꺼짐', FAILED: '⚠ 실패',
};

type ImgSize = 'sm' | 'md' | 'lg';
// 캡쳐 모니터링과 동일한 크기 토글/그리드 패턴 (Tailwind JIT용 리터럴 클래스)
const GRID: Record<ImgSize, string> = {
  sm: 'grid grid-cols-4 gap-1 sm:grid-cols-6 md:grid-cols-10',
  md: 'grid grid-cols-3 gap-1 sm:grid-cols-4 md:grid-cols-6',
  lg: 'grid grid-cols-2 gap-1 sm:grid-cols-3 md:grid-cols-4',
};
const SIZE_LABEL: { value: ImgSize; label: string }[] = [
  { value: 'sm', label: '작게' }, { value: 'md', label: '보통' }, { value: 'lg', label: '크게' },
];

function todayKst(): string {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

function fmtTime(iso: string): string {
  const kst = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
  return kst.toISOString().slice(11, 16);
}

function fmtDuration(ms: number | null): string {
  if (!ms || ms <= 0) return '';
  return `${(ms / 1000).toFixed(ms % 1000 === 0 ? 0 : 1)}초`;
}

interface MonitorClipListProps { classId: string }

export function MonitorClipList({ classId }: MonitorClipListProps) {
  const [date, setDate] = useState(todayKst());
  const [size, setSize] = useState<ImgSize>('md');
  const [clips, setClips] = useState<ClipRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [viewer, setViewer] = useState<ClipRow | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    fetch(`/api/v1/classes/${classId}/monitor-clips?date=${date}`)
      .then((r) => { if (!r.ok) throw new Error('fetch failed'); return r.json(); })
      .then((j: { data: { clips: ClipRow[] } }) => { if (!cancelled) setClips(j.data.clips); })
      .catch(() => { if (!cancelled) { setClips([]); setError(true); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [classId, date]);

  const summary = useMemo(() => {
    const s = { READY: 0, CAMERA_OFF: 0, FAILED: 0, PENDING: 0 } as Record<ClipStatus, number>;
    for (const c of clips) s[c.status] += 1;
    return s;
  }, [clips]);

  return (
    <div className="flex h-full flex-col">
      {/* 헤더 — 캡쳐 모니터링과 동일한 바 스타일 */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border-strong px-4 py-3">
        <input
          type="date"
          value={date}
          max={todayKst()}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          className="rounded bg-surface-panel dark:bg-[#26282d] px-2 py-1 text-sm text-foreground-strong"
        />
        <span className="text-sm text-muted-foreground">
          캡쳐 {summary.READY} · 카메라꺼짐 {summary.CAMERA_OFF}{summary.FAILED > 0 ? ` · 실패 ${summary.FAILED}` : ''}
        </span>
        <div className="ml-auto flex items-center gap-0.5 rounded-md border border-border-strong bg-surface-raised dark:border-control dark:bg-[#26282d] px-1.5 py-0.5" role="group" aria-label="이미지 크기">
          <span className="px-1 text-xs text-subtle-foreground">크기</span>
          {SIZE_LABEL.map((s) => (
            <button key={s.value} onClick={() => setSize(s.value)}
              className={`rounded px-2 py-0.5 text-xs ${size === s.value ? 'bg-orange-600/30 text-orange-100' : 'text-muted-foreground hover:text-foreground-bright'}`}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* 본문 */}
      <div className="flex-1 overflow-y-auto p-4">
        {loading && <p className="text-sm text-muted-foreground">불러오는 중…</p>}
        {error && <p className="text-sm text-red-600 dark:text-red-400">불러오지 못했습니다.</p>}
        {!loading && !error && clips.length === 0 && (
          <p className="text-sm text-subtle-foreground">이 날짜에 캡쳐된 모니터 클립이 없습니다.</p>
        )}
        {!loading && !error && clips.length > 0 && (
          <div className="rounded-lg bg-surface-panel dark:bg-[#26282d] p-3">
            <div className={GRID[size]}>
              {clips.map((c) => (
                <ClipThumb key={c.id} clip={c} onOpen={() => c.status === 'READY' && setViewer(c)} />
              ))}
            </div>
          </div>
        )}
      </div>

      {viewer && (
        <MonitorClipModal
          requestId={viewer.id}
          status="READY"
          userName={viewer.userName}
          userId={viewer.userId}
          subtitle={`${fmtTime(viewer.requestedAt)} · 요청 ${viewer.requestedByName}`}
          onClose={() => setViewer(null)}
        />
      )}
    </div>
  );
}

/** 캡쳐 모니터링의 CaptureThumb와 동일한 타일 스타일(상단 이름·하단 시간 오버레이). */
function ClipThumb({ clip, onOpen }: { clip: ClipRow; onOpen: () => void }) {
  const ready = clip.status === 'READY';
  return (
    <div className="group relative aspect-[16/10] overflow-hidden rounded-md bg-hover">
      {ready ? (
        <button
          onClick={onOpen}
          aria-label={`${clip.userName} 클립 재생`}
          className="flex h-full w-full cursor-pointer items-center justify-center bg-gradient-to-br from-control to-surface-raised"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-black/40 text-white transition-transform duration-150 group-hover:scale-110 group-hover:bg-red-600">
            <Play size={16} className="ml-0.5 fill-current" />
          </span>
        </button>
      ) : (
        <div className="flex h-full w-full items-center justify-center px-1 text-center text-[11px] leading-tight text-muted-foreground">
          {STATUS_TEXT[clip.status]}
        </div>
      )}
      {/* 상단 — 이름 · 길이 */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-1 bg-black/55 px-1.5 py-0.5 text-[11px] text-white">
        <span className="truncate">{clip.userName}</span>
        {ready && fmtDuration(clip.durationMs) && (
          <span className="shrink-0 tabular-nums text-zinc-200">{fmtDuration(clip.durationMs)}</span>
        )}
      </div>
      {/* 하단 — 시간 */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/55 px-1.5 py-0.5 text-[10px] text-zinc-200">
        {fmtTime(clip.requestedAt)}
      </div>
    </div>
  );
}
