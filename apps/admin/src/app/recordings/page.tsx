'use client';

import { useCallback, useEffect, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { DataTable, type Column } from '@/components/DataTable';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Video, Download, Trash2, Play, X } from 'lucide-react';

interface Recording {
  key: string;
  size: number;
  lastModified: string;
}

interface ClassOption {
  id: string;
  name: string;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export default function RecordingsPage() {
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [classFilter, setClassFilter] = useState('all');
  const [deleteTarget, setDeleteTarget] = useState<Recording | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewName, setPreviewName] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);

  const loadRecordings = useCallback(async () => {
    setIsLoading(true);
    try {
      const params = classFilter !== 'all' ? `?classId=${classFilter}` : '';
      const res = await fetch(`/admin/api/v1/admin/recordings${params}`);
      if (res.ok) {
        const json = await res.json();
        setRecordings(json.data?.recordings ?? json.data ?? []);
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

  const handleDelete = async () => {
    if (!deleteTarget) return;
    await fetch(`/admin/api/v1/admin/recordings/${encodeURIComponent(deleteTarget.key)}`, { method: 'DELETE' });
    setDeleteTarget(null);
    await loadRecordings();
  };

  const getDownloadUrl = async (key: string): Promise<string | null> => {
    try {
      const res = await fetch(`/admin/api/v1/admin/recordings/${encodeURIComponent(key)}/download`);
      if (res.ok) {
        const json = await res.json();
        return json.data?.url ?? null;
      }
    } catch { /* ignore */ }
    return null;
  };

  const handleDownload = async (r: Recording) => {
    const url = await getDownloadUrl(r.key);
    if (url) window.open(url, '_blank');
  };

  const handlePreview = async (r: Recording) => {
    if (!r.key.endsWith('.mp4')) {
      await handleDownload(r);
      return;
    }
    setPreviewLoading(true);
    setPreviewName(r.key.split('/').pop() ?? '');
    const url = await getDownloadUrl(r.key);
    setPreviewUrl(url);
    setPreviewLoading(false);
  };

  const columns: Column<Recording>[] = [
    {
      key: 'key', label: '파일명',
      render: (r) => (
        <button
          onClick={() => handlePreview(r)}
          className="flex items-center gap-2 font-medium text-white hover:text-orange-400 transition-colors"
        >
          {r.key.endsWith('.mp4') && <Play size={14} className="text-orange-400" />}
          <span>{r.key.split('/').pop()}</span>
        </button>
      ),
    },
    { key: 'size', label: '크기', render: (r) => formatFileSize(r.size) },
    { key: 'lastModified', label: '날짜', render: (r) => new Date(r.lastModified).toLocaleDateString('ko-KR') },
    {
      key: 'actions', label: '',
      render: (r) => (
        <div className="flex items-center gap-1">
          {r.key.endsWith('.mp4') && (
            <button onClick={() => handlePreview(r)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-orange-400" title="재생">
              <Play size={14} />
            </button>
          )}
          <button onClick={() => handleDownload(r)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-blue-400" title="다운로드">
            <Download size={14} />
          </button>
          <button onClick={() => setDeleteTarget(r)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-red-400" title="삭제">
            <Trash2 size={14} />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="recordings" />
      <main className="flex-1 p-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white">녹화 관리</h1>
          <p className="mt-1 text-sm text-zinc-500">녹화 파일 조회 및 관리</p>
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
          emptyMessage="녹화 파일이 없습니다"
          emptyIcon={Video}
        />

        <ConfirmDialog
          isOpen={!!deleteTarget}
          title="녹화 삭제"
          message={`'${deleteTarget?.key.split('/').pop()}' 파일을 삭제하시겠습니까?`}
          confirmText="삭제"
          danger
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
        />

        {/* 영상 미리보기 모달 */}
        {(previewUrl || previewLoading) && (
          <>
            <div className="fixed inset-0 z-50 bg-black/80 animate-fade-in" onClick={() => { setPreviewUrl(null); setPreviewLoading(false); }} />
            <div className="fixed inset-4 z-50 flex flex-col items-center justify-center animate-fade-in">
              {/* 상단 바 */}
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

              {/* 영상 플레이어 */}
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
