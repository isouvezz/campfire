'use client';

import { useCallback, useEffect, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { DataTable, type Column } from '@/components/DataTable';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Video, Download, Trash2 } from 'lucide-react';

interface Recording {
  id: string;
  fileName: string;
  className: string;
  classId: string;
  fileSize: number;
  createdAt: string;
  url: string;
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

  const loadRecordings = useCallback(async () => {
    setIsLoading(true);
    try {
      const params = classFilter !== 'all' ? `?classId=${classFilter}` : '';
      const res = await fetch(`/admin/api/v1/admin/recordings${params}`);
      if (res.ok) {
        const json = await res.json();
        setRecordings(json.data ?? []);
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
    await fetch(`/admin/api/v1/admin/recordings/${deleteTarget.id}`, { method: 'DELETE' });
    setDeleteTarget(null);
    await loadRecordings();
  };

  const columns: Column<Recording>[] = [
    { key: 'fileName', label: '파일명', render: (r) => <span className="font-medium text-white">{r.fileName}</span> },
    { key: 'className', label: '클래스', render: (r) => <span className="text-zinc-400">{r.className}</span> },
    { key: 'fileSize', label: '크기', render: (r) => formatFileSize(r.fileSize) },
    { key: 'createdAt', label: '날짜', render: (r) => new Date(r.createdAt).toLocaleDateString('ko-KR') },
    {
      key: 'actions', label: '',
      render: (r) => (
        <div className="flex items-center gap-1">
          <a href={r.url} target="_blank" rel="noopener noreferrer" className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-blue-400" title="다운로드">
            <Download size={14} />
          </a>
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
          message={`'${deleteTarget?.fileName}' 파일을 삭제하시겠습니까?`}
          confirmText="삭제"
          danger
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      </main>
    </div>
  );
}
