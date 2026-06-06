'use client';

import { useEffect, useState } from 'react';
import { X, Clock, Video, Eye } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';

interface AttendanceItem {
  id: string;
  userId: string;
  userName: string;
  userAvatarUrl: string | null;
  startedAt: string;
  endedAt: string | null;
  durationSec: number | null;
  mode: 'publisher' | 'viewer';
}

interface Props {
  classId: string;
  onClose: () => void;
}

function formatKST(iso: string): string {
  const d = new Date(iso);
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

function formatDuration(sec: number | null): string {
  if (sec === null) return '입장 중';
  if (sec < 60) return `${sec}초`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}분`;
  const h = Math.floor(m / 60);
  return `${h}시간 ${m % 60}분`;
}

/** 'YYYY-MM-DD' (KST 기준). 오늘 default. */
function todayKstDateStr(): string {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
  return fmt.format(new Date());
}

/**
 * 강의 출입 기록 모달. 매니저 이상 권한자가 강의 화면에서 열람.
 * 데이터: DwellSession type=VIDEO_LECTURE (LiveKit webhook 기반).
 *
 * 날짜 필터: from/to (KST). default는 from=to=오늘.
 */
export function LectureAttendanceModal({ classId, onClose }: Props) {
  const [items, setItems] = useState<AttendanceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fromDate, setFromDate] = useState<string>(() => todayKstDateStr());
  const [toDate, setToDate] = useState<string>(() => todayKstDateStr());

  useEscClose(onClose);
  const focusTrapRef = useFocusTrap<HTMLDivElement>();

  useEffect(() => {
    // AbortController로 진행 중 fetch 취소 — 날짜 빠른 변경 시 이전 응답이 나중에 도착해
    // 잘못된 날짜 데이터 화면 표시되던 race 방지.
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    const qs = new URLSearchParams({ limit: '300' });
    if (fromDate) qs.set('from', fromDate);
    if (toDate) qs.set('to', toDate);
    fetch(`/api/v1/classes/${classId}/lecture-attendance?${qs.toString()}`, { signal: ctrl.signal })
      .then(async (r) => {
        if (!r.ok) {
          const err = (await r.json().catch(() => null)) as { error?: { message?: string } } | null;
          setError(err?.error?.message ?? '조회 실패');
          setLoading(false);
          return;
        }
        const json = (await r.json()) as { data: AttendanceItem[] };
        setItems(json.data);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError('네트워크 오류');
        setLoading(false);
      });
    return () => { ctrl.abort(); };
  }, [classId, fromDate, toDate]);

  return (
    <>
      <div className="fixed inset-0 z-[90] bg-black/60" onClick={onClose} aria-hidden />
      <div className="fixed inset-0 z-[91] flex items-center justify-center p-4 pointer-events-none">
        <div ref={focusTrapRef} role="dialog" aria-modal="true" aria-label="강의 출입 기록" className="pointer-events-auto flex h-[80vh] max-h-[640px] w-full max-w-md flex-col overflow-hidden rounded-lg border border-control bg-surface-panel shadow-xl">
          <header className="flex items-center justify-between border-b border-control px-4 py-3">
            <h3 className="text-sm font-semibold text-foreground-strong">강의 출입 기록</h3>
            <button onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-control hover:text-foreground-strong" aria-label="닫기">
              <X size={16} />
            </button>
          </header>
          <div className="flex items-center gap-2 border-b border-control px-4 py-2.5 text-[12px]">
            <label className="flex items-center gap-1.5 text-muted-foreground">
              <span className="text-[11px]">기간</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                max={toDate || undefined}
                className="rounded bg-hover px-1.5 py-0.5 text-[12px] text-foreground-bright outline-none ring-1 ring-control focus:ring-orange-500"
              />
            </label>
            <span className="text-faint-foreground">~</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              min={fromDate || undefined}
              className="rounded bg-hover px-1.5 py-0.5 text-[12px] text-foreground-bright outline-none ring-1 ring-control focus:ring-orange-500"
            />
            <button
              type="button"
              onClick={() => { const t = todayKstDateStr(); setFromDate(t); setToDate(t); }}
              className="ml-auto rounded px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-control hover:text-foreground-bright"
              title="오늘로 재설정"
            >
              오늘
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">
            {loading && <div className="p-8 text-center text-sm text-subtle-foreground">불러오는 중…</div>}
            {error && <div className="p-8 text-center text-sm text-red-400">{error}</div>}
            {!loading && !error && items.length === 0 && (
              <div className="p-8 text-center text-sm text-subtle-foreground">기록 없음</div>
            )}
            {!loading && !error && items.length > 0 && (
              <ul className="divide-y divide-border-strong/60">
                {items.map((item) => (
                  <li key={item.id} className="flex items-center gap-3 px-4 py-2.5">
                    <Avatar userId={item.userId} name={item.userName} avatarUrl={item.userAvatarUrl} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[13px] text-foreground">{item.userName}</span>
                        {item.mode === 'viewer' ? (
                          <span className="flex items-center gap-0.5 rounded bg-control px-1 text-[9px] font-semibold text-muted-foreground" title="시청 입장">
                            <Eye size={9} aria-hidden /> 시청
                          </span>
                        ) : (
                          <span className="flex items-center gap-0.5 rounded bg-orange-500/15 px-1 text-[9px] font-semibold text-orange-400" title="카메라 입장">
                            <Video size={9} aria-hidden /> 카메라
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-subtle-foreground">
                        <span>{formatKST(item.startedAt)}</span>
                        {item.endedAt ? (
                          <>
                            <span className="text-faint-foreground">→</span>
                            <span>{formatKST(item.endedAt)}</span>
                          </>
                        ) : (
                          <span className="rounded bg-red-600/20 px-1 text-[10px] font-bold text-red-400">LIVE</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 text-[11px] tabular-nums text-muted-foreground">
                      <Clock size={10} aria-hidden />
                      <span>{formatDuration(item.durationSec)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
