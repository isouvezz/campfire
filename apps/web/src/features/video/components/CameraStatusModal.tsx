'use client';

import { useEffect, useState } from 'react';
import { X, Video, VideoOff } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';

interface Row { userId: string; name: string; avatarUrl: string | null; isOn: boolean; offSec: number | null }

function formatOff(sec: number | null): string {
  if (sec === null) return '';
  if (sec < 60) return `${sec}초째`;
  const m = Math.floor(sec / 60);
  return `${m}분째`;
}

/** 강의실 카메라 현황 — 매니저+ 가 참가자별 ON/OFF + OFF 경과 조회. */
export function CameraStatusModal({ classId, onClose }: { classId: string; onClose: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEscClose(onClose);
  const ref = useFocusTrap<HTMLDivElement>();

  useEffect(() => {
    const ctrl = new AbortController();
    function load() {
      fetch(`/api/v1/classes/${classId}/camera-status`, { signal: ctrl.signal })
        .then(async (r) => {
          if (!r.ok) { setError('조회 실패'); setLoading(false); return; }
          const json = await r.json() as { data: Row[] };
          setRows(json.data);
          setError(null); // 일시적 실패 후 성공하면 에러 해제 (sticky 방지)
          setLoading(false);
        })
        .catch((e: unknown) => { if (!(e instanceof DOMException && e.name === 'AbortError')) { setError('네트워크 오류'); setLoading(false); } });
    }
    load();
    // 5초마다 갱신
    const t = setInterval(load, 5000);
    return () => { ctrl.abort(); clearInterval(t); };
  }, [classId]);

  const offCount = rows.filter((r) => !r.isOn).length;

  return (
    <>
      <div className="fixed inset-0 z-[90] bg-black/60" onClick={onClose} aria-hidden />
      <div className="fixed inset-0 z-[91] flex items-center justify-center p-4 pointer-events-none">
        <div ref={ref} role="dialog" aria-modal="true" aria-label="카메라 현황" className="pointer-events-auto flex h-[80vh] max-h-[640px] w-full max-w-md flex-col overflow-hidden rounded-lg border border-[#3f4147] bg-[#2c2e35] shadow-xl">
          <header className="flex items-center justify-between border-b border-[#3f4147] px-4 py-3">
            <h3 className="text-sm font-semibold text-white">카메라 현황 {!loading && <span className="ml-1 text-xs font-normal text-zinc-400">(OFF {offCount}명)</span>}</h3>
            <button onClick={onClose} className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-white" aria-label="닫기"><X size={16} /></button>
          </header>
          <div className="flex-1 overflow-y-auto">
            {loading && <div className="p-8 text-center text-sm text-zinc-500">불러오는 중…</div>}
            {error && <div className="p-8 text-center text-sm text-red-400">{error}</div>}
            {!loading && !error && rows.length === 0 && <div className="p-8 text-center text-sm text-zinc-500">참가자 없음</div>}
            {!loading && !error && rows.length > 0 && (
              <ul className="divide-y divide-[#202225]/60">
                {rows.map((r) => (
                  <li key={r.userId} className="flex items-center gap-3 px-4 py-2.5">
                    <Avatar userId={r.userId} name={r.name} avatarUrl={r.avatarUrl} size="sm" />
                    <span className="min-w-0 flex-1 truncate text-[13px] text-zinc-100">{r.name}</span>
                    {r.isOn ? (
                      <span className="flex items-center gap-1 rounded bg-green-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-green-400"><Video size={11} aria-hidden /> ON</span>
                    ) : (
                      <span className="flex items-center gap-1 rounded bg-zinc-700 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-400"><VideoOff size={11} aria-hidden /> OFF {formatOff(r.offSec)}</span>
                    )}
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
