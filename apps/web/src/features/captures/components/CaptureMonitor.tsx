'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useCaptures } from '../hooks/useCaptures';
import { CaptureThumb } from './CaptureThumb';
import type { JobEntry } from '../lib/group-captures';
import { isFaceDetected } from '../../camera/lib/face-detect-lib';

function fmtTimeKst(iso?: string): string {
  if (!iso) return '';
  return new Date(new Date(iso).getTime() + 9 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

function todayKst(): string {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

// 08:00 ~ 19:50, 10분 단위 (value는 jobId 끝 4자리 HHMM과 매칭)
const SLOT_OPTIONS: { value: string; label: string }[] = (() => {
  const out: { value: string; label: string }[] = [];
  for (let h = 8; h <= 19; h++) {
    for (let m = 0; m < 60; m += 10) {
      const hh = String(h).padStart(2, '0');
      const mm = String(m).padStart(2, '0');
      out.push({ value: `${hh}${mm}`, label: `${hh}:${mm}` });
    }
  }
  return out;
})();

type ImgSize = 'sm' | 'md' | 'lg';
// 이미지 크기 → 시간대 그리드 열 수 / 학생 타일 너비 (Tailwind JIT용 리터럴 클래스)
const SLOT_GRID: Record<ImgSize, string> = {
  sm: 'grid grid-cols-6 gap-1 sm:grid-cols-8 md:grid-cols-12',
  md: 'grid grid-cols-4 gap-1 sm:grid-cols-6 md:grid-cols-8',
  lg: 'grid grid-cols-2 gap-1 sm:grid-cols-3 md:grid-cols-4',
};
const USER_TILE: Record<ImgSize, string> = { sm: 'w-28', md: 'w-40', lg: 'w-56' };
const SIZE_LABEL: { value: ImgSize; label: string }[] = [
  { value: 'sm', label: '작게' }, { value: 'md', label: '보통' }, { value: 'lg', label: '크게' },
];

/** 시간대 다중 선택 드롭다운 — 빈 Set이면 '전체 시간'. */
function SlotFilter({ value, onChange }: { value: Set<string>; onChange: (v: Set<string>) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  function toggle(v: string) {
    const next = new Set(value);
    if (next.has(v)) next.delete(v); else next.add(v);
    onChange(next);
  }

  const label = value.size === 0 ? '전체 시간' : `${value.size}개 시간대`;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 rounded bg-surface-panel dark:bg-[#26282d] px-2 py-1 text-sm text-foreground-strong"
        aria-haspopup="true" aria-expanded={open}
      >
        {label} <ChevronDown size={14} />
      </button>
      {open && (
        <div className="absolute left-0 z-30 mt-1 max-h-72 w-40 overflow-y-auto rounded-md border border-border-strong bg-surface-raised dark:border-control dark:bg-[#26282d] p-1 shadow-xl">
          <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm text-foreground-bright hover:bg-control/50">
            <input type="checkbox" checked={value.size === 0} onChange={() => onChange(new Set())} className="accent-orange-500" />
            전체 시간
          </label>
          <div className="my-1 border-t border-control/60" />
          {SLOT_OPTIONS.map((o) => (
            <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm text-foreground-bright hover:bg-control/50">
              <input type="checkbox" checked={value.has(o.value)} onChange={() => toggle(o.value)} className="accent-orange-500" />
              {o.label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

/** baseUrl: 조회 API 경로. downloadUrl: 다운로드 API 경로(없으면 버튼 숨김). */
export function CaptureMonitor({ baseUrl, downloadUrl }: { baseUrl: string; downloadUrl?: string }) {
  const [date, setDate] = useState(todayKst());
  const [selectedSlots, setSelectedSlots] = useState<Set<string>>(new Set());
  const [size, setSize] = useState<ImgSize>('md');
  const [tab, setTab] = useState<'slot' | 'user'>('slot');
  const [exclude, setExclude] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [faceOnly, setFaceOnly] = useState(false);
  const [viewer, setViewer] = useState<JobEntry | null>(null);
  const { data, loading, error } = useCaptures(baseUrl, date);

  const excludeSet = useMemo(
    () => new Set(exclude.split(/\s+/).map((s) => s.trim()).filter(Boolean)),
    [exclude],
  );

  // 선택한 시간대(HHMM)에 해당하는 잡만 — 'all'이면 전체
  const visibleJobs = useMemo(
    () => (data?.jobs ?? []).filter((j) => selectedSlots.size === 0 || selectedSlots.has(j.jobId.slice(-4))),
    [data, selectedSlots],
  );

  function toggleCollapse(jobId: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(jobId)) next.delete(jobId); else next.add(jobId);
      return next;
    });
  }
  const expandAll = () => setCollapsed(new Set());
  const collapseAll = () => setCollapsed(new Set(visibleJobs.map((j) => j.jobId)));

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border-strong px-4 py-3">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
          className="rounded bg-surface-panel dark:bg-[#26282d] px-2 py-1 text-sm text-foreground-strong" />
        <SlotFilter value={selectedSlots} onChange={setSelectedSlots} />
        <div className="flex gap-1">
          <button onClick={() => setTab('slot')} className={`rounded px-3 py-1 text-sm ${tab === 'slot' ? 'bg-orange-600/20 text-orange-200' : 'text-muted-foreground'}`}>시간대</button>
          <button onClick={() => setTab('user')} className={`rounded px-3 py-1 text-sm ${tab === 'user' ? 'bg-orange-600/20 text-orange-200' : 'text-muted-foreground'}`}>학생</button>
        </div>
        <label className="flex items-center gap-1.5 text-[12px] text-hover-foreground">
          <input type="checkbox" checked={faceOnly} onChange={(e) => setFaceOnly(e.target.checked)} className="rounded border-control-strong bg-hover" />
          <span>얼굴 미인식만</span>
        </label>
        <div className="ml-auto flex items-center gap-2">
          <div className="flex items-center gap-0.5 rounded-md border border-border-strong bg-surface-raised dark:border-control dark:bg-[#26282d] px-1.5 py-0.5" role="group" aria-label="이미지 크기">
            <span className="px-1 text-xs text-subtle-foreground">이미지 크기</span>
            {SIZE_LABEL.map((s) => (
              <button key={s.value} onClick={() => setSize(s.value)}
                className={`rounded px-2 py-0.5 text-xs ${size === s.value ? 'bg-orange-600/30 text-orange-100' : 'text-muted-foreground hover:text-foreground-bright'}`}>
                {s.label}
              </button>
            ))}
          </div>
          <input value={exclude} onChange={(e) => setExclude(e.target.value)} placeholder="제외할 사용자명 (스페이스 구분)"
            className="w-64 rounded bg-surface-panel dark:bg-[#26282d] px-2 py-1 text-sm text-foreground-strong placeholder-faint-foreground" />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {loading && <p className="text-sm text-muted-foreground">불러오는 중…</p>}
        {error && <p className="text-sm text-red-600 dark:text-red-400">불러오지 못했습니다.</p>}
        {data && tab === 'slot' && visibleJobs.length === 0 && (
          <p className="text-sm text-subtle-foreground">해당 시간대에 기록이 없습니다.</p>
        )}
        {data && tab === 'slot' && visibleJobs.length > 0 && (
          <div className="mb-2 flex gap-3 text-xs text-muted-foreground">
            <button onClick={expandAll} className="hover:text-foreground-bright">모두 펴기</button>
            <button onClick={collapseAll} className="hover:text-foreground-bright">모두 접기</button>
          </div>
        )}
        {data && tab === 'slot' && visibleJobs.map((job) => {
          const isCollapsed = collapsed.has(job.jobId);
          return (
          <div key={job.jobId} className="mb-4 rounded-lg bg-surface-panel dark:bg-[#26282d] p-3">
            <div className="mb-2 flex items-center justify-between text-sm font-semibold text-foreground-strong">
              <button onClick={() => toggleCollapse(job.jobId)} className="flex items-baseline gap-1.5 hover:text-orange-200">
                {isCollapsed ? <ChevronRight size={16} className="self-center" /> : <ChevronDown size={16} className="self-center" />}
                <span>{job.jobId.slice(-4, -2)}:{job.jobId.slice(-2)}</span>
                <span className="text-xs font-normal text-muted-foreground">캡쳐 {job.summary.captured} / 스킵 {job.summary.skipped} / 무응답 {job.summary.noResponse}</span>
              </button>
              {downloadUrl && (
                <a href={`${downloadUrl}?jobId=${job.jobId}`} className="rounded bg-orange-600/80 px-2 py-1 text-xs text-white">파일로 다운로드</a>
              )}
            </div>
            {!isCollapsed && (
              <div className={SLOT_GRID[size]}>
                {job.entries
                  .filter((e) => !excludeSet.has(e.name))
                  .filter((e) => !faceOnly || (e.status === 'captured' && !isFaceDetected(e.faceConfidence)))
                  .map((e, i) => (
                    <CaptureThumb key={e.userId} index={i + 1} entry={e} onOpen={setViewer} compact={size === 'sm'} />
                  ))}
              </div>
            )}
          </div>
          );
        })}
        {data && tab === 'user' && data.roster.filter((m) => !excludeSet.has(m.name)).map((m) => (
          <div key={m.userId} className="mb-3">
            <div className="mb-1 text-sm font-medium text-foreground-bright">{m.name}</div>
            <div className="flex gap-1 overflow-x-auto">
              {visibleJobs.map((job) => {
                const e = job.entries.find((x) => x.userId === m.userId);
                return e ? <div key={job.jobId} className={`${USER_TILE[size]} shrink-0`}><CaptureThumb index={0} entry={e} onOpen={setViewer} compact={size === 'sm'} /></div> : null;
              })}
            </div>
          </div>
        ))}
      </div>

      {viewer && viewer.captureId && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/80 p-6" onClick={() => setViewer(null)}>
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <img
              src={`/api/v1/camera-captures/${viewer.captureId}/image`}
              alt={viewer.name}
              className="max-h-[82vh] w-auto rounded-lg shadow-2xl"
            />
            <div className="mt-2 text-center text-sm text-white">{viewer.name} · {fmtTimeKst(viewer.capturedAt)}</div>
            <button
              onClick={() => setViewer(null)}
              className="absolute -right-3 -top-3 flex h-8 w-8 items-center justify-center rounded-full bg-zinc-800 text-white hover:bg-zinc-700"
              aria-label="닫기"
            >✕</button>
          </div>
        </div>
      )}
    </div>
  );
}
