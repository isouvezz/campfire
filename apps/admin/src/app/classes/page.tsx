'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { DataTable, type Column } from '@/components/DataTable';
import { SearchInput } from '@/components/SearchInput';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Breadcrumb } from '@/components/Breadcrumb';
import { BookOpen, Plus, Archive, Trash2, Eye, RotateCcw, Copy } from 'lucide-react';
import { useToast } from '@/components/Toast';
import {
  STATUS_TABS,
  filterClasses,
  formatInstructors,
  formatCreatedAtKR,
  getClassStatusBadgeClass,
  getClassStatusLabel,
  buildCreateClassBody,
  buildClonePayload,
  buildArchiveTogglePayload,
  type ClassItem,
  type StatusFilter,
} from './_lib';

export default function ClassesPage() {
  const router = useRouter();
  useSession(); // mounted for session refresh side-effects
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createDesc, setCreateDesc] = useState('');
  const [createId, setCreateId] = useState('');
  const [creating, setCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ClassItem | null>(null);
  const [cloneTarget, setCloneTarget] = useState<ClassItem | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<ClassItem | null>(null);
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

  // hotfix 2026-05-10: prod의 /admin/api/auth/session 400 응답 → status가 'loading' 머물거나
  // 'authenticated' 도달 안 함 → useSession 게이트가 fetch 안 실행, 페이지 영구 스켈레톤.
  // 게이트 제거하고 mount-once fetch 복원 (PR #175 이전 동작).
  useEffect(() => {
    loadClasses();
  }, [loadClasses]);

  const filtered = filterClasses(classes, { search, statusFilter });

  const handleCreate = async () => {
    if (!createName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch('/admin/api/v1/admin/classes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildCreateClassBody(createName, createDesc, createId)),
      });
      if (res.ok) {
        toast('클래스가 생성되었습니다', 'success');
        setCreateName('');
        setCreateDesc('');
        setCreateId('');
        setShowCreateForm(false);
        await loadClasses();
      } else {
        const j = await res.json().catch(() => null);
        toast(j?.error?.message ?? '생성 실패', 'error');
      }
    } catch { toast('생성 실패', 'error'); }
    setCreating(false);
  };

  const handleClone = async () => {
    if (!cloneTarget) return;
    const cls = cloneTarget;
    setCloneTarget(null);
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${cls.id}/clone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildClonePayload(cls.name)),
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

  const handleArchiveToggle = async () => {
    if (!archiveTarget) return;
    const cls = archiveTarget;
    setArchiveTarget(null);
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${cls.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildArchiveTogglePayload(cls.isArchived)),
      });
      if (!res.ok) toast(cls.isArchived ? '보관 해제 실패' : '보관 실패', 'error');
      await loadClasses();
    } catch { toast(cls.isArchived ? '보관 해제 실패' : '보관 실패', 'error'); }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${deleteTarget.id}`, { method: 'DELETE' });
      if (!res.ok) { toast('삭제 실패', 'error'); return; }
      setDeleteTarget(null);
      await loadClasses();
    } catch { toast('삭제 실패', 'error'); }
  };

  const columns: Column<ClassItem>[] = [
    { key: 'name', label: '클래스명', render: (r) => <span className="font-medium text-white">{r.name}</span> },
    { key: 'instructors', label: '강사', render: (r) => formatInstructors(r.instructors) },
    { key: 'members', label: '멤버', render: (r) => r.memberCount ?? 0 },
    { key: 'channels', label: '채널', render: (r) => r.channelCount ?? 0 },
    {
      key: 'status', label: '상태',
      render: (r) => (
        <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${getClassStatusBadgeClass(r.isArchived)}`}>
          {getClassStatusLabel(r.isArchived)}
        </span>
      ),
    },
    {
      key: 'createdAt', label: '생성일',
      render: (r) => formatCreatedAtKR(r.createdAt),
    },
    {
      key: 'actions', label: '',
      render: (r) => (
        <div className="flex items-center gap-1">
          <button onClick={(e) => { e.stopPropagation(); router.push(`/classes/${r.id}`); }} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-white" title="상세보기">
            <Eye size={14} />
          </button>
          <button onClick={(e) => { e.stopPropagation(); setCloneTarget(r); }} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-blue-400" title="복제">
            <Copy size={14} />
          </button>
          <button onClick={(e) => { e.stopPropagation(); setArchiveTarget(r); }} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-yellow-400" title={r.isArchived ? '보관 해제' : '보관'}>
            {r.isArchived ? <RotateCcw size={14} /> : <Archive size={14} />}
          </button>
          <button onClick={(e) => { e.stopPropagation(); setDeleteTarget(r); }} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-red-400" title="삭제">
            <Trash2 size={14} />
          </button>
        </div>
      ),
    },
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
              <input
                type="text"
                value={createId}
                onChange={(e) => setCreateId(e.target.value)}
                placeholder="id (선택, 예: 2026-sswu)"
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
            {STATUS_TABS.map((tab) => (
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

        <ConfirmDialog
          isOpen={!!cloneTarget}
          title="클래스 복제"
          message={`'${cloneTarget?.name}' 클래스를 복제합니다. 채널 구조가 함께 복사됩니다. 계속할까요?`}
          confirmText="복제"
          onConfirm={handleClone}
          onCancel={() => setCloneTarget(null)}
        />

        <ConfirmDialog
          isOpen={!!archiveTarget}
          title={archiveTarget?.isArchived ? '보관 해제' : '클래스 보관'}
          message={archiveTarget?.isArchived
            ? `'${archiveTarget?.name}' 클래스의 보관을 해제하시겠습니까?`
            : `'${archiveTarget?.name}' 클래스를 보관하시겠습니까? 보관된 클래스는 목록에서 숨겨집니다.`}
          confirmText={archiveTarget?.isArchived ? '보관 해제' : '보관'}
          onConfirm={handleArchiveToggle}
          onCancel={() => setArchiveTarget(null)}
        />
      </main>
    </div>
  );
}
