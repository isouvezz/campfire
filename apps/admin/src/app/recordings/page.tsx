'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { DataTable, type Column } from '@/components/DataTable';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Breadcrumb } from '@/components/Breadcrumb';
import { Video, Download, Trash2, Play, X, FileVideo, OctagonAlert } from 'lucide-react';
import { useToast } from '@/components/Toast';
import {
  type RecordingStatus,
  type RecordingTrigger,
  STATUS_LABEL,
  getStatusSuffix,
  formatFileSize,
  formatDurationMs,
  formatStartedAt,
  isPlayable,
  isInFlight,
  buildRecordingsListUrl,
} from './_lib';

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
  triggeredBy: RecordingTrigger;
}

interface ClassOption {
  id: string;
  name: string;
}

export default function RecordingsPage() {
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [classFilter, setClassFilter] = useState('all');
  const [deleteTarget, setDeleteTarget] = useState<Recording | null>(null);
  const [abortTarget, setAbortTarget] = useState<Recording | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewName, setPreviewName] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [detailTarget, setDetailTarget] = useState<Recording | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);
  const [abortingId, setAbortingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const masterCheckboxRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const loadRecordings = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(buildRecordingsListUrl(classFilter));
      if (res.ok) {
        const json = await res.json();
        setRecordings(json.data?.recordings ?? []);
      } else {
        setLoadError(`녹화 목록을 불러오지 못했습니다 (HTTP ${res.status})`);
      }
    } catch {
      setLoadError('네트워크 오류로 녹화 목록을 불러오지 못했습니다');
    }
    setIsLoading(false);
  }, [classFilter]);

  const loadClasses = useCallback(async () => {
    try {
      const res = await fetch('/admin/api/v1/admin/classes');
      if (res.ok) {
        const json = await res.json();
        setClasses((json.data ?? []).map((c: ClassOption) => ({ id: c.id, name: c.name })));
      } else {
        setLoadError(`클래스 목록을 불러오지 못했습니다 (HTTP ${res.status})`);
      }
    } catch {
      setLoadError('네트워크 오류로 클래스 목록을 불러오지 못했습니다');
    }
  }, []);

  useEffect(() => { loadClasses(); }, [loadClasses]);
  useEffect(() => { loadRecordings(); }, [loadRecordings]);

  const handleAbort = async () => {
    if (!abortTarget) return;
    setAbortingId(abortTarget.id);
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
    setAbortingId(null);
    await loadRecordings();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeletingId(deleteTarget.id);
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
    setDeletingId(null);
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
    setPreviewLoading(false);
    if (!url) {
      toast('영상 URL을 가져올 수 없습니다', 'error');
      return;
    }
    setPreviewUrl(url);
  };

  const filteredRecordings = recordings; // currently all recordings (filter is server-side via classId param)

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filteredRecordings.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredRecordings.map((r) => r.id)));
    }
  };

  const clearSelection = () => setSelectedIds(new Set());

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    setBulkDeleting(true);
    setBulkDeleteConfirm(false);
    try {
      const res = await fetch('/admin/api/v1/admin/recordings/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: Array.from(selectedIds) }),
      });
      const json = await res.json() as { data?: { success: number; failed: number }; error?: { message?: string } };
      if (res.ok) {
        const { success, failed } = json.data!;
        if (failed > 0) {
          toast(`${success}개 삭제 완료, ${failed}개 실패`, 'error');
        } else {
          toast(`${success}개 녹화를 삭제했습니다`, 'success');
        }
        clearSelection();
        await loadRecordings();
      } else {
        toast(json.error?.message ?? '일괄 삭제 실패', 'error');
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : '네트워크 오류', 'error');
    } finally {
      setBulkDeleting(false);
    }
  };

  // Sync master checkbox indeterminate state
  if (masterCheckboxRef.current) {
    masterCheckboxRef.current.indeterminate =
      selectedIds.size > 0 && selectedIds.size < filteredRecordings.length;
  }

  const columns: Column<Recording>[] = [
    {
      key: 'select',
      label: '선택',
      sortable: false,
      render: (r) => (
        <input
          type="checkbox"
          checked={selectedIds.has(r.id)}
          onChange={() => toggleSelect(r.id)}
          onClick={(e) => e.stopPropagation()}
          className="h-4 w-4 cursor-pointer accent-orange-500"
          aria-label={`${r.className} 선택`}
        />
      ),
    },
    {
      key: 'class', label: '강의',
      render: (r) => {
        const playable = isPlayable(r.status, r.fileKey);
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
              {(r.status === 'FAILED' || r.status === 'ABORTED') && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setDetailTarget(r); }}
                  className="mt-0.5 block truncate text-left text-[11px] text-amber-400 hover:text-amber-300 hover:underline"
                  title="클릭하여 상세 보기"
                >
                  ⚠ {r.errorReason || '사유 미확인'}
                </button>
              )}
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
            {getStatusSuffix(r.status, r.triggeredBy)}
          </span>
        );
      },
    },
    { key: 'duration', label: '재생시간', render: (r) => <span className="text-sm text-zinc-400">{formatDurationMs(r.durationMs)}</span> },
    { key: 'size', label: '크기', render: (r) => <span className="text-zinc-400">{formatFileSize(r.fileSize)}</span> },
    {
      key: 'actions', label: '', sortable: false,
      render: (r) => {
        const playable = isPlayable(r.status, r.fileKey);
        const inFlight = isInFlight(r.status);
        return (
          <div className="flex items-center gap-1">
            {inFlight && (
              <button
                onClick={() => setAbortTarget(r)}
                disabled={abortingId === r.id}
                className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-orange-400 disabled:cursor-not-allowed disabled:opacity-40"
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
            {!inFlight && (
              <button
                onClick={() => setDeleteTarget(r)}
                disabled={deletingId === r.id}
                className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-40"
                title="삭제"
              >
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

        {loadError && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-red-700/50 bg-red-950/40 px-4 py-3 text-sm text-red-300">
            <Video size={14} className="shrink-0 text-red-400" />
            {loadError}
          </div>
        )}

        <div className="mb-4 flex items-center gap-3">
          <select
            value={classFilter}
            onChange={(e) => { setClassFilter(e.target.value); clearSelection(); }}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none"
          >
            <option value="all">전체 클래스</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          {filteredRecordings.length > 0 && (
            <label className="flex cursor-pointer items-center gap-2 text-sm text-zinc-400 select-none">
              <input
                type="checkbox"
                ref={masterCheckboxRef}
                checked={selectedIds.size === filteredRecordings.length && filteredRecordings.length > 0}
                onChange={toggleSelectAll}
                className="h-4 w-4 cursor-pointer accent-orange-500"
                aria-label="전체 선택"
              />
              전체 선택
            </label>
          )}
        </div>

        {selectedIds.size > 0 && (
          <div className="mb-4 flex items-center justify-between rounded-lg border border-orange-700/50 bg-orange-950/30 px-4 py-3">
            <span className="text-sm text-orange-200">
              {selectedIds.size}개 선택됨
            </span>
            <div className="flex gap-2">
              <button
                onClick={clearSelection}
                className="rounded-lg bg-zinc-800 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-700"
              >
                선택 해제
              </button>
              <button
                onClick={() => setBulkDeleteConfirm(true)}
                disabled={bulkDeleting}
                className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {bulkDeleting ? '삭제 중...' : `${selectedIds.size}개 삭제`}
              </button>
            </div>
          </div>
        )}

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
          isOpen={bulkDeleteConfirm}
          title="일괄 삭제 확인"
          message={`선택한 ${selectedIds.size}개 녹화를 영구 삭제합니다. S3 파일과 DB 기록 모두 제거되며 복구할 수 없습니다.`}
          confirmText="삭제"
          danger
          onConfirm={handleBulkDelete}
          onCancel={() => setBulkDeleteConfirm(false)}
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

        {/* Failure detail modal — errorReason 클릭 시 표시 */}
        {detailTarget && (
          <>
            <div className="fixed inset-0 z-50 bg-black/70 animate-fade-in" onClick={() => setDetailTarget(null)} />
            <div className="fixed left-1/2 top-1/2 z-50 w-[min(90vw,560px)] -translate-x-1/2 -translate-y-1/2 rounded-xl bg-zinc-900 border border-zinc-700 p-6 shadow-2xl animate-fade-in" onClick={(e) => e.stopPropagation()}>
              <div className="mb-4 flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold text-white">녹화 실패 상세</h2>
                  <p className="mt-0.5 text-xs text-zinc-500">{detailTarget.className}</p>
                </div>
                <button
                  onClick={() => setDetailTarget(null)}
                  className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white"
                  aria-label="닫기"
                >
                  <X size={18} />
                </button>
              </div>
              <dl className="space-y-2.5 text-sm">
                <Detail label="상태" value={<span className={`rounded px-2 py-0.5 text-[11px] font-medium ${STATUS_LABEL[detailTarget.status].className}`}>{STATUS_LABEL[detailTarget.status].text}{getStatusSuffix(detailTarget.status, detailTarget.triggeredBy)}</span>} />
                <Detail label="사유" value={<span className="text-amber-300">{detailTarget.errorReason || '사유 미확인 (LiveKit egress 미전달)'}</span>} mono />
                <Detail label="시작" value={formatStartedAt(detailTarget.startedAt)} />
                <Detail label="종료" value={detailTarget.endedAt ? formatStartedAt(detailTarget.endedAt) : '—'} />
                <Detail label="재생시간" value={formatDurationMs(detailTarget.durationMs)} />
                <Detail label="Recording ID" value={detailTarget.id} mono />
                <Detail label="Egress ID" value={detailTarget.egressId} mono />
                <Detail label="Room" value={detailTarget.roomName} mono />
                {detailTarget.fileKey && <Detail label="파일 키" value={detailTarget.fileKey} mono />}
              </dl>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function Detail({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <dt className="w-24 shrink-0 text-xs uppercase tracking-wide text-zinc-500">{label}</dt>
      <dd className={`min-w-0 flex-1 break-all text-zinc-200 ${mono ? 'font-mono text-xs' : ''}`}>{value}</dd>
    </div>
  );
}
