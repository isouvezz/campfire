'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { DataTable, type Column } from '@/components/DataTable';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Breadcrumb } from '@/components/Breadcrumb';
import { Video, Download, Trash2, Play, X, FileVideo, FileText } from 'lucide-react';

interface Recording {
  key: string;
  size: number;
  lastModified: string;
  duration?: number;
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

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function parseRecordingKey(key: string, classMap: Map<string, string>): { displayName: string; dateStr: string } {
  const parts = key.split('/');
  const filename = parts[parts.length - 1] ?? key;

  // Try to extract classId from path
  let className = '';
  for (const part of parts) {
    if (classMap.has(part)) {
      className = classMap.get(part) ?? '';
      break;
    }
  }

  // Try to extract date from filename
  let dateStr = '';
  const dateMatch = filename.match(/(\d{4})-(\d{2})-(\d{2})T?(\d{2}):?(\d{2}):?(\d{2})?/);
  if (dateMatch) {
    const [, year, month, day, hour, min] = dateMatch;
    dateStr = `${year}.${month}.${day} ${hour}:${min}`;
  }

  if (className && dateStr) {
    return { displayName: className, dateStr };
  }

  return { displayName: filename, dateStr };
}

function getFileIcon(key: string) {
  if (key.endsWith('.mp4') || key.endsWith('.webm') || key.endsWith('.mkv')) {
    return <FileVideo size={16} className="text-orange-400" />;
  }
  if (key.endsWith('.json') || key.endsWith('.txt') || key.endsWith('.log')) {
    return <FileText size={16} className="text-blue-400" />;
  }
  return <FileVideo size={16} className="text-zinc-500" />;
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

  const classMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of classes) {
      map.set(c.id, c.name);
    }
    return map;
  }, [classes]);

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
    const parsed = parseRecordingKey(r.key, classMap);
    setPreviewName(parsed.displayName + (parsed.dateStr ? ` \xB7 ${parsed.dateStr}` : ''));
    const url = await getDownloadUrl(r.key);
    setPreviewUrl(url);
    setPreviewLoading(false);
  };

  const columns: Column<Recording>[] = [
    {
      key: 'key', label: '\uD30C\uC77C\uBA85',
      render: (r) => {
        const parsed = parseRecordingKey(r.key, classMap);
        const isVideo = r.key.endsWith('.mp4') || r.key.endsWith('.webm');
        return (
          <button
            onClick={() => handlePreview(r)}
            className="flex items-center gap-3 text-left transition-colors hover:text-orange-400"
          >
            {isVideo ? (
              <div className="flex h-10 w-16 shrink-0 items-center justify-center rounded-md bg-zinc-800 border border-zinc-700">
                <Play size={14} className="text-orange-400" />
              </div>
            ) : (
              <div className="flex h-10 w-16 shrink-0 items-center justify-center rounded-md bg-zinc-800 border border-zinc-700">
                {getFileIcon(r.key)}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                {getFileIcon(r.key)}
                <span className="font-medium text-white truncate">{parsed.displayName}</span>
              </div>
              {parsed.dateStr && (
                <span className="text-xs text-zinc-500">{parsed.dateStr}</span>
              )}
            </div>
          </button>
        );
      },
    },
    {
      key: 'duration', label: '\uC7AC\uC0DD\uC2DC\uAC04',
      render: (r) => (
        <span className="text-zinc-400 text-sm">
          {r.duration != null ? formatDuration(r.duration) : '\u2014'}
        </span>
      ),
    },
    { key: 'size', label: '\uD06C\uAE30', render: (r) => <span className="text-zinc-400">{formatFileSize(r.size)}</span> },
    {
      key: 'lastModified', label: '\uB0A0\uC9DC',
      render: (r) => {
        const d = new Date(r.lastModified);
        const month = d.getMonth() + 1;
        const day = d.getDate();
        const hours = d.getHours();
        const minutes = d.getMinutes().toString().padStart(2, '0');
        const ampm = hours < 12 ? '\uC624\uC804' : '\uC624\uD6C4';
        const displayHour = hours % 12 || 12;
        return <span className="whitespace-nowrap text-xs text-zinc-500">{month}\uC6D4 {day}\uC77C {ampm} {displayHour}:{minutes}</span>;
      },
    },
    {
      key: 'actions', label: '', sortable: false,
      render: (r) => (
        <div className="flex items-center gap-1">
          {r.key.endsWith('.mp4') && (
            <button onClick={() => handlePreview(r)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-orange-400" title="\uC7AC\uC0DD">
              <Play size={14} />
            </button>
          )}
          <button onClick={() => handleDownload(r)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-blue-400" title="\uB2E4\uC6B4\uB85C\uB4DC">
            <Download size={14} />
          </button>
          <button onClick={() => setDeleteTarget(r)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-red-400" title="\uC0AD\uC81C">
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
        <Breadcrumb items={[{ label: '\uB300\uC2DC\uBCF4\uB4DC', href: '/' }, { label: '\uB179\uD654 \uAD00\uB9AC' }]} />
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white">\uB179\uD654 \uAD00\uB9AC</h1>
          <p className="mt-1 text-sm text-zinc-500">\uB179\uD654 \uD30C\uC77C \uC870\uD68C \uBC0F \uAD00\uB9AC</p>
        </div>

        <div className="mb-4">
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none"
          >
            <option value="all">\uC804\uCCB4 \uD074\uB798\uC2A4</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>

        <DataTable
          columns={columns}
          data={recordings}
          isLoading={isLoading}
          emptyMessage="\uB179\uD654 \uD30C\uC77C\uC774 \uC5C6\uC2B5\uB2C8\uB2E4"
          emptyDescription="\uC120\uD0DD\uD55C \uD074\uB798\uC2A4\uC5D0 \uB179\uD654 \uD30C\uC77C\uC774 \uC544\uC9C1 \uC5C6\uC2B5\uB2C8\uB2E4"
          emptyIcon={Video}
        />

        <ConfirmDialog
          isOpen={!!deleteTarget}
          title="\uB179\uD654 \uC0AD\uC81C"
          message={`'${deleteTarget?.key.split('/').pop()}' \uD30C\uC77C\uC744 \uC0AD\uC81C\uD558\uC2DC\uACA0\uC2B5\uB2C8\uAE4C?`}
          confirmText="\uC0AD\uC81C"
          danger
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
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
                      title="\uB2E4\uC6B4\uB85C\uB4DC"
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
                    \uC601\uC0C1 \uB85C\uB529 \uC911...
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
