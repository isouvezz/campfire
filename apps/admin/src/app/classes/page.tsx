'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AdminSidebar } from '@/components/AdminSidebar';
import { DataTable, type Column } from '@/components/DataTable';
import { SearchInput } from '@/components/SearchInput';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Breadcrumb } from '@/components/Breadcrumb';
import { BookOpen, Plus, Archive, Trash2, Eye, RotateCcw, Copy } from 'lucide-react';
import { useToast } from '@/components/Toast';

interface ClassItem {
  id: string;
  name: string;
  description: string | null;
  isArchived: boolean;
  createdAt: string;
  _count: { enrollments: number; channels: number };
  enrollments: Array<{ user: { name: string }; role: string }>;
}

type StatusFilter = 'all' | 'active' | 'archived';

export default function ClassesPage() {
  const router = useRouter();
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createDesc, setCreateDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ClassItem | null>(null);
  const { toast } = useToast();

  const loadClasses = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/admin/api/v1/admin/classes');
      if (res.ok) {
        const json = await res.json();
        setClasses(json.data ?? []);
      }
    } catch { /* ignore */ }
    setIsLoading(false);
  }, []);

  useEffect(() => { loadClasses(); }, [loadClasses]);

  const filtered = classes.filter((c) => {
    if (statusFilter === 'active' && c.isArchived) return false;
    if (statusFilter === 'archived' && !c.isArchived) return false;
    if (search && !c.name.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const handleCreate = async () => {
    if (!createName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch('/admin/api/v1/admin/classes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: createName.trim(), description: createDesc.trim() || null }),
      });
      if (res.ok) {
        toast('클래스가 생성되었습니다', 'success');
        setCreateName('');
        setCreateDesc('');
        setShowCreateForm(false);
        await loadClasses();
      } else { toast('생성 실패', 'error'); }
    } catch { toast('생성 실패', 'error'); }
    setCreating(false);
  };

  const handleClone = async (cls: ClassItem) => {
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${cls.id}/clone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: `${cls.name} (복사본)` }),
      });
      if (res.ok) {
        const json = await res.json();
        toast(`'${json.data.name}' 클래스가 복제되었습니다 (채널 ${json.data.channelCount}개)`, 'success');
        await loadClasses();
      } else {
        toast('클래스 복제 실패', 'error');
      }
    } catch { toast('클래스 복제 실패', 'error'); }
  };

  const handleArchiveToggle = async (cls: ClassItem) => {
    try {
      await fetch(`/admin/api/v1/admin/classes/${cls.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isArchived: !cls.isArchived }),
      });
      await loadClasses();
    } catch { /* ignore */ }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await fetch(`/admin/api/v1/admin/classes/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await loadClasses();
    } catch { /* ignore */ }
  };

  const instructorNames = (cls: ClassItem) => {
    const instructors = cls.enrollments?.filter((e) => e.role === 'INSTRUCTOR') ?? [];
    return instructors.map((e) => e.user.name).join(', ') || '-';
  };

  const columns: Column<ClassItem>[] = [
    { key: 'name', label: '클래스명', render: (r) => <span className="font-medium text-white">{r.name}</span> },
    { key: 'instructors', label: '강사', render: (r) => instructorNames(r) },
    { key: 'members', label: '멤버', render: (r) => r._count?.enrollments ?? 0 },
    { key: 'channels', label: '채널', render: (r) => r._count?.channels ?? 0 },
    {
      key: 'status', label: '상태',
      render: (r) => (
        <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${r.isArchived ? 'bg-zinc-700 text-zinc-400' : 'bg-green-500/10 text-green-400'}`}>
          {r.isArchived ? '보관됨' : '활성'}
        </span>
      ),
    },
    {
      key: 'createdAt', label: '생성일',
      render: (r) => new Date(r.createdAt).toLocaleDateString('ko-KR'),
    },
    {
      key: 'actions', label: '',
      render: (r) => (
        <div className="flex items-center gap-1">
          <button onClick={(e) => { e.stopPropagation(); router.push(`/classes/${r.id}`); }} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-white" title="상세보기">
            <Eye size={14} />
          </button>
          <button onClick={(e) => { e.stopPropagation(); handleClone(r); }} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-blue-400" title="복제">
            <Copy size={14} />
          </button>
          <button onClick={(e) => { e.stopPropagation(); handleArchiveToggle(r); }} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-yellow-400" title={r.isArchived ? '보관 해제' : '보관'}>
            {r.isArchived ? <RotateCcw size={14} /> : <Archive size={14} />}
          </button>
          <button onClick={(e) => { e.stopPropagation(); setDeleteTarget(r); }} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-red-400" title="삭제">
            <Trash2 size={14} />
          </button>
        </div>
      ),
    },
  ];

  const tabs: { key: StatusFilter; label: string }[] = [
    { key: 'all', label: '전체' },
    { key: 'active', label: '활성' },
    { key: 'archived', label: '보관됨' },
  ];

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="classes" />
      <main className="flex-1 p-8">
        <Breadcrumb items={[{ label: '대시보드', href: '/' }, { label: '클래스 관리' }]} />
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">클래스 관리</h1>
            <p className="mt-1 text-sm text-zinc-500">클래스 생성, 수정, 보관 관리</p>
          </div>
          <button
            onClick={() => setShowCreateForm(!showCreateForm)}
            className="flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-orange-500"
          >
            <Plus size={16} />
            새 클래스
          </button>
        </div>

        {showCreateForm && (
          <div className="mb-6 rounded-xl border border-zinc-800 bg-[#2c2e35] p-5">
            <h3 className="mb-4 text-sm font-semibold text-white">새 클래스 생성</h3>
            <div className="flex gap-3">
              <input
                type="text"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                placeholder="클래스명"
                className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white placeholder-zinc-600 focus:border-zinc-500 focus:outline-none"
              />
              <input
                type="text"
                value={createDesc}
                onChange={(e) => setCreateDesc(e.target.value)}
                placeholder="설명 (선택사항)"
                className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white placeholder-zinc-600 focus:border-zinc-500 focus:outline-none"
              />
              <button
                onClick={handleCreate}
                disabled={creating || !createName.trim()}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-orange-500 disabled:opacity-40"
              >
                {creating ? '생성 중...' : '생성'}
              </button>
              <button onClick={() => setShowCreateForm(false)} className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-400 hover:bg-zinc-700">
                취소
              </button>
            </div>
          </div>
        )}

        <div className="mb-4 flex items-center gap-4">
          <div className="flex rounded-lg border border-zinc-800 bg-[#1e1f22]">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                onClick={() => setStatusFilter(tab.key)}
                className={`px-4 py-2 text-xs font-medium transition-colors ${
                  statusFilter === tab.key ? 'bg-zinc-700 text-white' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="w-64">
            <SearchInput value={search} onChange={setSearch} placeholder="클래스명 검색..." />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={filtered}
          isLoading={isLoading}
          emptyMessage="클래스가 없습니다"
          emptyIcon={BookOpen}
          onRowClick={(r) => router.push(`/classes/${r.id}`)}
        />

        <ConfirmDialog
          isOpen={!!deleteTarget}
          title="클래스 삭제"
          message={`'${deleteTarget?.name}' 클래스를 삭제하시겠습니까? 모든 채널, 메시지, 등록 정보가 삭제됩니다.`}
          confirmText="삭제"
          danger
          requireInput={deleteTarget?.name}
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      </main>
    </div>
  );
}
