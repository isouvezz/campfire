'use client';

import { useEffect, useMemo, useState } from 'react';
import { Play, VideoOff, AlertTriangle, Loader2, ChevronLeft, ChevronRight, Clapperboard } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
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

const STATUS_META: Record<ClipStatus, { label: string; tone: string }> = {
  READY: { label: '재생 가능', tone: 'text-emerald-600 dark:text-emerald-400' },
  PENDING: { label: '대기 중', tone: 'text-amber-600 dark:text-amber-400' },
  CAMERA_OFF: { label: '카메라 꺼짐', tone: 'text-subtle-foreground' },
  FAILED: { label: '실패', tone: 'text-red-600 dark:text-red-400' },
};

function todayKstYmd(): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** YYYY-MM-DD 를 delta일 만큼 이동(달력 경계 안전, UTC 기준 계산). */
function shiftYmd(ymd: string, delta: number): string {
  const p = ymd.split('-');
  const dt = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + delta));
  return dt.toISOString().slice(0, 10);
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
}

function fmtDuration(ms: number | null): string {
  if (!ms || ms <= 0) return '';
  return `${(ms / 1000).toFixed(ms % 1000 === 0 ? 0 : 1)}초`;
}

function fmtDateLabel(ymd: string): string {
  const p = ymd.split('-');
  const m = Number(p[1]);
  const d = Number(p[2]);
  const dt = new Date(Date.UTC(Number(p[0]), m - 1, d));
  const wd = ['일', '월', '화', '수', '목', '금', '토'][dt.getUTCDay()] ?? '';
  return `${m}월 ${d}일 (${wd})`;
}

interface MonitorClipListProps { classId: string }

export function MonitorClipList({ classId }: MonitorClipListProps) {
  const today = todayKstYmd();
  const [date, setDate] = useState<string>(today);
  const [clips, setClips] = useState<ClipRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<{ id: string; status: ClipStatus; userName: string; userId: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/v1/classes/${classId}/monitor-clips?date=${date}`)
      .then((r) => (r.ok ? r.json() : { data: { clips: [] } }))
      .then((j: { data: { clips: ClipRow[] } }) => { if (!cancelled) setClips(j.data.clips); })
      .catch(() => { if (!cancelled) setClips([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [classId, date]);

  const counts = useMemo(() => {
    const c = { READY: 0, CAMERA_OFF: 0, FAILED: 0, PENDING: 0 } as Record<ClipStatus, number>;
    for (const clip of clips) c[clip.status] += 1;
    return c;
  }, [clips]);

  const isToday = date === today;

  return (
    <div className="flex h-full flex-col bg-canvas">
      {/* 헤더 — 날짜 네비 + 요약 */}
      <div className="shrink-0 border-b border-border-strong px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex items-center gap-1 rounded-lg border border-border-strong bg-surface-raised p-0.5">
            <button
              onClick={() => setDate((d) => shiftYmd(d, -1))}
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground-strong"
              aria-label="이전 날"
            >
              <ChevronLeft size={16} />
            </button>
            <label className="relative flex cursor-pointer items-center px-2 text-sm font-semibold text-foreground-strong tabular-nums">
              {fmtDateLabel(date)}
              <input
                type="date"
                value={date}
                max={today}
                onChange={(e) => e.target.value && setDate(e.target.value)}
                className="absolute inset-0 cursor-pointer opacity-0"
                aria-label="날짜 선택"
              />
            </label>
            <button
              onClick={() => setDate((d) => shiftYmd(d, 1))}
              disabled={isToday}
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground-strong disabled:opacity-30"
              aria-label="다음 날"
            >
              <ChevronRight size={16} />
            </button>
          </div>
          {!isToday && (
            <button
              onClick={() => setDate(today)}
              className="rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-hover hover:text-foreground-strong"
            >
              오늘
            </button>
          )}

          <div className="ml-auto flex items-center gap-3 text-xs">
            <SummaryChip dotClass="bg-emerald-500" label="재생 가능" n={counts.READY} />
            <SummaryChip dotClass="bg-zinc-400" label="카메라 꺼짐" n={counts.CAMERA_OFF} />
            {counts.FAILED > 0 && <SummaryChip dotClass="bg-red-500" label="실패" n={counts.FAILED} />}
          </div>
        </div>
      </div>

      {/* 본문 */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {loading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="aspect-video animate-pulse rounded-xl bg-surface-raised" />
            ))}
          </div>
        ) : clips.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-surface-raised text-subtle-foreground">
              <Clapperboard size={26} />
            </span>
            <div>
              <p className="text-sm font-medium text-foreground-strong">이 날짜에 캡쳐된 클립이 없어요</p>
              <p className="mt-0.5 text-xs text-subtle-foreground">멤버 프로필에서 ‘영상 캡쳐’로 모니터 클립을 남길 수 있습니다.</p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
            {clips.map((c, i) => (
              <ClipCard
                key={c.id}
                clip={c}
                index={i}
                onPlay={() => c.status === 'READY' && setOpen({ id: c.id, status: c.status, userName: c.userName, userId: c.userId })}
              />
            ))}
          </div>
        )}
      </div>

      {open && (
        <MonitorClipModal
          requestId={open.id}
          status={open.status === 'READY' ? 'READY' : open.status === 'CAMERA_OFF' ? 'CAMERA_OFF' : 'FAILED'}
          userName={open.userName}
          userId={open.userId}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

function SummaryChip({ dotClass, label, n }: { dotClass: string; label: string; n: number }) {
  return (
    <span className="flex items-center gap-1.5 text-muted-foreground">
      <span className={`h-2 w-2 rounded-full ${dotClass}`} />
      <span className="hidden sm:inline">{label}</span>
      <b className="font-semibold tabular-nums text-foreground-strong">{n}</b>
    </span>
  );
}

function ClipCard({ clip, index, onPlay }: { clip: ClipRow; index: number; onPlay: () => void }) {
  const ready = clip.status === 'READY';
  const meta = STATUS_META[clip.status];

  return (
    <div
      className="group animate-in fade-in slide-in-from-bottom-2 duration-300"
      style={{ animationDelay: `${Math.min(index, 12) * 35}ms`, animationFillMode: 'backwards' }}
    >
      <button
        onClick={onPlay}
        disabled={!ready}
        className={`relative block w-full overflow-hidden rounded-xl border border-border-strong bg-surface-raised text-left transition-all ${
          ready ? 'cursor-pointer hover:-translate-y-0.5 hover:border-border-strong hover:shadow-lg' : 'cursor-default'
        }`}
      >
        {/* 썸네일 타일 */}
        <div className="relative flex aspect-video items-center justify-center overflow-hidden bg-gradient-to-br from-control via-surface-raised to-modal">
          {ready ? (
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-sm transition-transform duration-200 group-hover:scale-110 group-hover:bg-red-600">
              <Play size={18} className="ml-0.5 fill-current" />
            </span>
          ) : (
            <span className="flex flex-col items-center gap-1.5 text-subtle-foreground">
              {clip.status === 'PENDING' ? (
                <Loader2 size={20} className="animate-spin" />
              ) : clip.status === 'FAILED' ? (
                <AlertTriangle size={20} className="text-red-500/70" />
              ) : (
                <VideoOff size={20} />
              )}
              <span className="text-[11px] font-medium">{meta.label}</span>
            </span>
          )}

          {/* 길이 배지 */}
          {ready && fmtDuration(clip.durationMs) && (
            <span className="absolute bottom-1.5 right-1.5 rounded bg-black/55 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white">
              {fmtDuration(clip.durationMs)}
            </span>
          )}
        </div>

        {/* 푸터 */}
        <div className="flex items-center gap-2 px-2.5 py-2">
          <Avatar userId={clip.userId} name={clip.userName} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-foreground-strong">{clip.userName}</p>
            <p className="truncate text-[11px] text-subtle-foreground">
              {fmtTime(clip.requestedAt)} · {clip.requestedByName}
            </p>
          </div>
          {!ready && <span className={`shrink-0 text-[10px] font-medium ${meta.tone}`}>{meta.label}</span>}
        </div>
      </button>
    </div>
  );
}
