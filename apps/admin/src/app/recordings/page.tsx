'use client';

import { useCallback, useEffect, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { DataTable, type Column } from '@/components/DataTable';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Breadcrumb } from '@/components/Breadcrumb';
import { Video, Download, Trash2, Play, X, FileVideo, OctagonAlert } from 'lucide-react';
import { useToast } from '@/components/Toast';

type RecordingStatus = 'STARTING' | 'ACTIVE' | 'ENDING' | 'COMPLETED' | 'FAILED' | 'ABORTED';

interface Recording {
  id: string;
  egressId: string;
  classId: string;
  className: string;
  roomName: string;
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  fileKey: string | null;
  fileSize: string | null;
  status: RecordingStatus;
  errorReason: string | null;
  triggeredBy: 'AUTO' | 'ADMIN_EMERGENCY';
}

interface ClassOption {
  id: string;
  name: string;
}

const STATUS_LABEL: Record<RecordingStatus, { text: string; className: string }> = {
  STARTING:  { text: '시작 중',   className: 'bg-zinc-700/40 text-zinc-300' },
  ACTIVE:    { text: '녹화 중',   className: 'bg-red-900/40 text-red-300 animate-pulse' },
  ENDING:    { text: '종료 중',   className: 'bg-zinc-700/40 text-zinc-300' },
  COMPLETED: { text: '완료',      className: 'bg-emerald-900/40 text-emerald-300' },
  FAILED:    { text: '실패',      className: 'bg-amber-900/40 text-amber-300' },
  ABORTED:   { text: '응급 정지', className: 'bg-orange-900/40 text-orange-300' },
};

function formatFileSize(raw: string | null): string {
  if (!raw) return '—';
  const bytes = Number(raw);
  if (!Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function formatDurationMs(ms: number | null): string {
  if (!ms || ms <= 0) return '—';
  const seconds = Math.floor(ms / 1000);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatStartedAt(iso: string): string {
  const d = new Date(iso);
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const hours = d.getHours();
  const minutes = d.getMinutes().toString().padStart(2, '0');
  const ampm = hours < 12 ? '오전' : '오후';
  const displayHour = hours % 12 || 12;
  return `${month}월 ${day}일 ${ampm} ${displayHour}:${minutes}`;
}

export default function RecordingsPage() {
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [classFilter, setClassFilter] = useState('all');
  const [deleteTarget, setDeleteTarget] = useState<Recording | null>(null);
  const [abortTarget, setAbortTarget] = useState<Recording | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewName, setPreviewName] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const { toast } = useToast();

  const loadRecordings = useCallback(async () => {
    setIsLoading(true);
    try {
      const params = classFilter !== 'all' ? `?classId=${classFilter}` : '';
      const res = await fetch(`/admin/api/v1/admin/recordings${params}`);
      if (res.ok) {
        const json = await res.json();
        setRecordings(json.data?.recordings ?? []);
      }
    } catch { /* ignore */ }
    setIsLoading(false);
  }, [classFilter]);

  const loadClasses = useCallback(async () => {
    try {
      const res = await fetch('/admin/api/v1/admin/classes');
      if (res.ok) {
        const json = await res.json();
        setClasses((json.data ?? []).map((c: ClassOption) => ({ id: c.id, name: c.name })));
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => { loadClasses(); }, [loadClasses]);
  useEffect(() => { loadRecordings(); }, [loadRecordings]);

  const handleAbort = async () => {
    if (!abortTarget) return;
    try {
      const res = await fetch(`/admin/api/v1/admin/recordings/${encodeURIComponent(abortTarget.id)}/abort`, {
        method: 'POST',
      });
      if (res.ok) toast('녹화가 응급 정지되었습니다', 'success');
      else {
        const err = await res.json().catch(() => null) as { error?: { message?: string } } | null;
        toast(err?.error?.message ?? '정지 실패', 'error');
      }
    } catch { toast('정지 실패', 'error'); }
    setAbortTarget(null);
    await loadRecordings();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await fetch('/admin/api/v1/admin/recordings', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: deleteTarget.id }),
      });
      if (res.ok) toast('삭제되었습니다', 'success');
      else toast('삭제 실패', 'error');
    } catch { toast('삭제 실패', 'error'); }
    setDeleteTarget(null);
    await loadRecordings();
  };

  const getDownloadUrl = async (id: string): Promise<string | null> => {
    try {
      const res = await fetch(`/admin/api/v1/admin/recordings/${encodeURIComponent(id)}/download`);
      if (res.ok) {
        const json = await res.json();
        return json.data?.url ?? null;
      }
    } catch { /* ignore */ }
    return null;
  };

  const handleDownload = async (r: Recording) => {
    const url = await getDownloadUrl(r.id);
    if (url) window.open(url, '_blank');
  };

  const handlePreview = async (r: Recording) => {
    if (r.status !== 'COMPLETED' && r.status !== 'ABORTED') return;
    setPreviewLoading(true);
    setPreviewName(`${r.className} · ${formatStartedAt(r.startedAt)}`);
    const url = await getDownloadUrl(r.id);
    setPreviewUrl(url);
    setPreviewLoading(false);
  };

  const columns: Column<Recording>[] = [
    {
      key: 'class', label: '강의',
      render: (r) => {
        const playable = (r.status === 'COMPLETED' || r.status === 'ABORTED') && !!r.fileKey;
        return (
          <button
            onClick={() => playable && handlePreview(r)}
            disabled={!playable}
            className="flex items-center gap-3 text-left transition-colors disabled:cursor-default enabled:hover:text-orange-400"
          >
            <div className="flex h-10 w-16 shrink-0 items-center justify-center rounded-md bg-zinc-800 border border-zinc-700">
              {playable ? <Play size={14} className="text-orange-400" /> : <FileVideo size={14} className="text-zinc-500" />}
            </div>
            <div className="min-w-0">
              <div className="font-medium text-white truncate">{r.className}</div>
              <span className="text-xs text-zinc-500">{formatStartedAt(r.startedAt)}</span>
            </div>
          </button>
        );
      },
    },
    {
      key: 'status', label: '상태',
      render: (r) => {
        const meta = STATUS_LABEL[r.status];
        return (
          <span className={`rounded px-2 py-0.5 text-[11px] font-medium ${meta.className}`}>
            {meta.text}
            {r.triggeredBy === 'ADMIN_EMERGENCY' && r.status === 'ABORTED' && ' (관리자)'}
          </span>
        );
      },
    },
    { key: 'duration', label: '재생시간', render: (r) => <span className="text-sm text-zinc-400">{formatDurationMs(r.durationMs)}</span> },
    { key: 'size', label: '크기', render: (r) => <span className="text-zinc-400">{formatFileSize(r.fileSize)}</span> },
    {
      key: 'actions', label: '', sortable: false,
      render: (r) => {
        const playable = (r.status === 'COMPLETED' || r.status === 'ABORTED') && !!r.fileKey;
        const inFlight = r.status === 'STARTING' || r.status === 'ACTIVE' || r.status === 'ENDING';
        return (
          <div className="flex items-center gap-1">
            {inFlight && (
              <button
                onClick={() => setAbortTarget(r)}
                className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-orange-400"
                title="응급 정지 (강의 중인 자동 녹화 강제 종료)"
              >
                <OctagonAlert size={14} />
              </button>
            )}
            {playable && (
              <button onClick={() => handlePreview(r)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-orange-400" title="재생">
                <Play size={14} />
              </button>
            )}
            {playable && (
              <button onClick={() => handleDownload(r)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-blue-400" title="다운로드">
                <Download size={14} />
              </button>
            )}
            {r.errorReason && (
              <span className="text-[11px] text-amber-400" title={r.errorReason}>⚠</span>
            )}
            {!inFlight && (
              <button onClick={() => setDeleteTarget(r)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-red-400" title="삭제">
                <Trash2 size={14} />
              </button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="recordings" />
      <main className="flex-1 p-8">
        <Breadcrumb items={[{ label: '대시보드', href: '/' }, { label: '녹화 관리' }]} />
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white">녹화 관리</h1>
          <p className="mt-1 text-sm text-zinc-500">화상 강의 자동 녹화 — 진행 중 녹화는 응급 정지 가능</p>
        </div>

        <div className="mb-4">
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none"
          >
            <option value="all">전체 클래스</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>

        <DataTable
          columns={columns}
          data={recordings}
          isLoading={isLoading}
          emptyMessage="녹화 기록이 없습니다"
          emptyDescription="강의가 시작되면 자동으로 기록됩니다"
          emptyIcon={Video}
        />

        <ConfirmDialog
          isOpen={!!deleteTarget}
          title="녹화 삭제"
          message={`${deleteTarget?.className} (${deleteTarget ? formatStartedAt(deleteTarget.startedAt) : ''}) 녹화를 삭제하시겠습니까? 파일과 기록 모두 제거됩니다.`}
          confirmText="삭제"
          danger
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
        />

        <ConfirmDialog
          isOpen={!!abortTarget}
          title="녹화 응급 정지"
          message={`${abortTarget?.className} (${abortTarget ? formatStartedAt(abortTarget.startedAt) : ''}) 녹화를 강제로 종료합니다. 진행 중이던 강의는 영향 없으나 이 녹화는 ABORTED 상태로 남습니다. 계속할까요?`}
          confirmText="응급 정지"
          danger
          onConfirm={handleAbort}
          onCancel={() => setAbortTarget(null)}
        />

        {(previewUrl || previewLoading) && (
          <>
            <div className="fixed inset-0 z-50 bg-black/80 animate-fade-in" onClick={() => { setPreviewUrl(null); setPreviewLoading(false); }} />
            <div className="fixed inset-4 z-50 flex flex-col items-center justify-center animate-fade-in">
              <div className="mb-4 flex w-full max-w-4xl items-center justify-between">
                <span className="truncate text-sm text-zinc-400">{previewName}</span>
                <div className="flex items-center gap-2">
                  {previewUrl && (
                    <a
                      href={previewUrl}
                      download
                      onClick={(e) => e.stopPropagation()}
                      className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white"
                      title="다운로드"
                    >
                      <Download size={18} />
                    </a>
                  )}
                  <button
                    onClick={() => { setPreviewUrl(null); setPreviewLoading(false); }}
                    className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {previewLoading ? (
                <div className="flex h-96 w-full max-w-4xl items-center justify-center rounded-xl bg-zinc-900">
                  <div className="flex items-center gap-3 text-zinc-500">
                    <svg className="h-5 w-5 animate-spin" viewBox="0 0 24 24" fill="none">
                      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
                      <path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" className="opacity-75" />
                    </svg>
                    영상 로딩 중...
                  </div>
                </div>
              ) : previewUrl ? (
                <video
                  src={previewUrl}
                  controls
                  autoPlay
                  className="max-h-[80vh] w-full max-w-4xl rounded-xl bg-black"
                  onClick={(e) => e.stopPropagation()}
                />
              ) : null}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
