'use client';

import { useState } from 'react';
import { Play, Download, Film, X } from 'lucide-react';
import {
  formatDurationMs,
  formatFileSize,
  formatStartedAt,
  getStatusMeta,
} from '../_lib';
import { useRecordings } from '../hooks/useRecordings';

interface RecordingsViewProps {
  classId: string;
}

export function RecordingsView({ classId }: RecordingsViewProps) {
  const { recordings, isLoading, error, reload } = useRecordings(classId);
  const [playUrl, setPlayUrl] = useState<string | null>(null);
  const [actionError, setActionError] = useState(false);

  async function fetchUrl(id: string): Promise<string | null> {
    setActionError(false);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/recordings/${id}/download`);
      if (!res.ok) { setActionError(true); return null; }
      const json = await res.json() as { data: { url: string } };
      return json.data.url;
    } catch {
      setActionError(true);
      return null;
    }
  }

  async function handlePlay(id: string) {
    const url = await fetchUrl(id);
    if (url) setPlayUrl(url);
  }

  async function handleDownload(id: string) {
    const url = await fetchUrl(id);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  }

  return (
    <div className="flex h-full flex-col bg-canvas">
      {actionError && (
        <div className="bg-red-100 px-4 py-2 text-xs text-red-700 dark:bg-red-900/40 dark:text-red-300">재생 URL을 가져오지 못했습니다. 다시 시도해 주세요.</div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {error && (
          <div className="flex flex-col items-center justify-center py-16 text-subtle-foreground">
            <p className="text-sm font-medium text-red-600 dark:text-red-400">녹화 목록을 불러오지 못했습니다.</p>
            <button onClick={reload} className="mt-3 rounded bg-control px-3 py-1.5 text-xs text-foreground-bright hover:bg-control-strong">다시 시도</button>
          </div>
        )}

        {!error && !isLoading && recordings.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-subtle-foreground">
            <Film size={32} className="mb-3 opacity-30" />
            <p className="text-sm font-medium">녹화가 없습니다</p>
          </div>
        )}

        {recordings.length > 0 && (
          <table className="w-full text-left text-sm text-hover-foreground">
            <thead className="sticky top-0 bg-surface-raised text-[11px] uppercase text-subtle-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">시작 시각</th>
                <th className="px-4 py-2 font-medium">상태</th>
                <th className="px-4 py-2 font-medium">재생시간</th>
                <th className="px-4 py-2 font-medium">크기</th>
                <th className="px-4 py-2 font-medium">AI 요약</th>
                <th className="px-4 py-2 text-right font-medium">재생/다운로드</th>
              </tr>
            </thead>
            <tbody>
              {recordings.map((r) => {
                const meta = getStatusMeta(r.status);
                return (
                  <tr key={r.id} className="border-b border-border-strong/50">
                    <td className="px-4 py-2.5">{formatStartedAt(r.startedAt)}</td>
                    <td className="px-4 py-2.5">
                      <span className={`rounded px-2 py-0.5 text-[11px] ${meta.className}`}>{meta.text}</span>
                    </td>
                    <td className="px-4 py-2.5 tabular-nums">{formatDurationMs(r.durationMs)}</td>
                    <td className="px-4 py-2.5 tabular-nums">{formatFileSize(r.fileSize)}</td>
                    <td className="px-4 py-2.5">
                      {r.aiSummaryEnabled ? (
                        <span className="rounded bg-emerald-100 px-2 py-0.5 text-[11px] text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">AI 요약</span>
                      ) : (
                        <span className="rounded bg-control/40 px-2 py-0.5 text-[11px] text-muted-foreground">요약 안 함</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex justify-end gap-1.5">
                        {r.playable ? (
                          <>
                            <button onClick={() => { void handlePlay(r.id); }} className="rounded bg-control p-1.5 text-foreground-bright hover:bg-control-strong" title="재생" aria-label="재생">
                              <Play size={14} />
                            </button>
                            <button onClick={() => { void handleDownload(r.id); }} className="rounded bg-control p-1.5 text-foreground-bright hover:bg-control-strong" title="다운로드" aria-label="다운로드">
                              <Download size={14} />
                            </button>
                          </>
                        ) : (
                          <span className="text-[11px] text-faint-foreground">{r.status === 'FAILED' ? '실패' : '준비 중'}</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {isLoading && (
          <div className="flex items-center justify-center gap-2 py-6 text-sm text-subtle-foreground">
            <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
              <path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" className="opacity-75" />
            </svg>
            불러오는 중
          </div>
        )}
      </div>

      {playUrl && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 p-4" onClick={() => setPlayUrl(null)}>
          <div className="relative w-full max-w-4xl" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setPlayUrl(null)} className="absolute -top-9 right-0 rounded p-1.5 text-zinc-300 hover:text-white" aria-label="닫기">
              <X size={20} />
            </button>
            <video src={playUrl} controls autoPlay className="max-h-[80vh] w-full rounded-lg bg-black" />
          </div>
        </div>
      )}
    </div>
  );
}
