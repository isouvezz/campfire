'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AdminSidebar } from '@/components/AdminSidebar';
import { DataTable, type Column } from '@/components/DataTable';
import { SearchInput } from '@/components/SearchInput';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Breadcrumb } from '@/components/Breadcrumb';
import { Users, Plus, Upload, Download, Eye, UserX, KeyRound, Trash2, X } from 'lucide-react';
import { CSVImportModal, downloadCSV } from '@/components/CSVImportModal';
import { useToast } from '@/components/Toast';
import { ROLE_BADGE, ROLE_LABELS } from '@/lib/constants';
import type { ClassRole } from '@campfire/shared';

interface UserClassEntry {
  id: string;
  name: string;
  role: ClassRole;
}
interface UserItem {
  id: string;
  name: string;
  email: string;
  globalRole: string;
  isActive: boolean;
  createdAt: string;
  enrollmentCount: number;
  classes: UserClassEntry[];
}
interface ClassOption { id: string; name: string }

function formatClassesText(classes: UserClassEntry[]): string {
  if (classes.length === 0) return '';
  return classes.map((c) => `${c.name} (${ROLE_LABELS[c.role] ?? c.role})`).join(', ');
}

function formatClassesCSV(classes: UserClassEntry[]): string {
  if (classes.length === 0) return '';
  return classes.map((c) => `${c.name} (${ROLE_LABELS[c.role] ?? c.role})`).join('; ');
}

type RoleFilter =
  | 'all'
  | 'ADMIN'
  | 'INSTRUCTOR'
  | 'ASSISTANT'
  | 'MANAGER'
  | 'MENTOR'
  | 'STUDENT'
  | 'BOT'
  | 'USER';

export default function UsersPage() {
  const router = useRouter();
  const [users, setUsers] = useState<UserItem[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [classFilter, setClassFilter] = useState<string>('all');

  // CSV import modal
  const [showCSVModal, setShowCSVModal] = useState(false);
  const { toast } = useToast();

  // Create user modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({ name: '', email: '', password: '', globalRole: 'USER' });
  const [creating, setCreating] = useState(false);

  // Action dialogs
  const [deleteTarget, setDeleteTarget] = useState<UserItem | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<UserItem | null>(null);
  const [resetPwTarget, setResetPwTarget] = useState<UserItem | null>(null);

  const loadUsers = useCallback(async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (roleFilter !== 'all') params.set('role', roleFilter);
      if (classFilter !== 'all') params.set('classId', classFilter);
      if (search) params.set('q', search);
      const qs = params.toString();
      const res = await fetch(`/admin/api/v1/admin/users${qs ? `?${qs}` : ''}`);
      if (res.ok) {
        const json = await res.json();
        setUsers(json.data ?? []);
      }
    } catch { /* ignore */ }
    setIsLoading(false);
  }, [roleFilter, classFilter, search]);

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
  useEffect(() => { loadUsers(); }, [loadUsers]);

  // Server-side filtering — users already filtered by role and search
  const filtered = users;

  const handleCreate = async () => {
    if (!createForm.name.trim() || !createForm.email.trim() || !createForm.password.trim()) return;
    setCreating(true);
    try {
      const res = await fetch('/admin/api/v1/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(createForm),
      });
      if (res.ok) {
        setCreateForm({ name: '', email: '', password: '', globalRole: 'USER' });
        setShowCreateModal(false);
        toast('사용자가 생성되었습니다', 'success');
        await loadUsers();
      } else {
        const err = await res.json().catch(() => null) as { error?: { message?: string } } | null;
        toast(err?.error?.message ?? '생성 실패', 'error');
      }
    } catch (err) { console.warn('[users] create 실패', err); toast('네트워크 오류', 'error'); }
    setCreating(false);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await fetch(`/admin/api/v1/admin/users/${deleteTarget.id}`, { method: 'DELETE' });
      if (res.ok) toast('사용자가 삭제되었습니다', 'success');
      else {
        const err = await res.json().catch(() => null) as { error?: { message?: string } } | null;
        toast(err?.error?.message ?? '삭제 실패', 'error');
      }
    } catch { toast('네트워크 오류', 'error'); }
    setDeleteTarget(null);
    await loadUsers();
  };

  const handleDeactivate = async () => {
    if (!deactivateTarget) return;
    try {
      const res = await fetch(`/admin/api/v1/admin/users/${deactivateTarget.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !deactivateTarget.isActive }),
      });
      if (res.ok) toast(deactivateTarget.isActive ? '비활성화되었습니다' : '활성화되었습니다', 'success');
      else {
        const err = await res.json().catch(() => null) as { error?: { message?: string } } | null;
        toast(err?.error?.message ?? '처리 실패', 'error');
      }
    } catch { toast('네트워크 오류', 'error'); }
    setDeactivateTarget(null);
    await loadUsers();
  };

  const handleResetPassword = async () => {
    if (!resetPwTarget) return;
    try {
      const res = await fetch(`/admin/api/v1/admin/users/${resetPwTarget.id}/reset-password`, { method: 'POST' });
      if (res.ok) {
        const json = await res.json();
        toast(`임시 비밀번호: ${json.data?.temporaryPassword ?? '(생성됨)'}`, 'success');
      } else { toast('초기화 실패', 'error'); }
    } catch { toast('초기화 실패', 'error'); }
    setResetPwTarget(null);
  };

  const handleCSVImport = async (rows: Record<string, string>[]) => {
    const res = await fetch('/admin/api/v1/admin/users/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ users: rows.map(r => ({ name: r['name'] ?? '', email: r['email'] ?? '', password: r['password'] ?? 'changeme123!', globalRole: r['role'] ?? 'USER' })) }),
    });
    const json = await res.json();
    if (res.ok) {
      await loadUsers();
      return { success: json.data?.created ?? 0, failed: json.data?.failed ?? 0, errors: json.data?.errors };
    }
    return { success: 0, failed: rows.length, errors: [json.error?.message ?? '요청 실패'] };
  };

  const handleExportCSV = () => {
    if (filtered.length === 0) { toast('내보낼 데이터가 없습니다', 'error'); return; }
    // 파일명 — 클래스 필터 적용 시 슬러그(클래스 id 8자) 포함해 어떤 컨텍스트의 export인지 명시
    const classSlug = classFilter !== 'all' ? `_${classFilter.slice(0, 8)}` : '';
    downloadCSV(
      filtered.map(u => ({
        이름: u.name,
        이메일: u.email,
        역할: ROLE_LABELS[u.globalRole] ?? u.globalRole,
        상태: u.isActive ? '활성' : '비활성',
        '소속 클래스': formatClassesCSV(u.classes),
        '클래스 수': String(u.enrollmentCount ?? 0),
        생성일: new Date(u.createdAt).toLocaleDateString('ko-KR'),
      })),
      `users${classSlug}_${new Date().toISOString().slice(0,10)}`,
    );
    toast('CSV 내보내기 완료', 'success');
  };

  const columns: Column<UserItem>[] = [
    { key: 'name', label: '이름', render: (r) => <span className="font-medium text-white">{r.name}</span> },
    { key: 'email', label: '이메일', render: (r) => <span className="text-zinc-400">{r.email}</span> },
    {
      key: 'globalRole', label: '역할',
      render: (r) => (
        <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${ROLE_BADGE[r.globalRole] ?? ROLE_BADGE['USER']}`}>
          {ROLE_LABELS[r.globalRole] ?? r.globalRole}
        </span>
      ),
    },
    {
      key: 'isActive', label: '상태',
      render: (r) => (
        <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${r.isActive ? 'bg-green-500/10 text-green-400' : 'bg-zinc-700 text-zinc-500'}`}>
          {r.isActive ? '활성' : '비활성'}
        </span>
      ),
    },
    {
      key: 'classes', label: '소속 클래스', sortable: false,
      render: (r) => {
        if (r.classes.length === 0) return <span className="text-zinc-600">—</span>;
        const fullText = formatClassesText(r.classes);
        return (
          <div className="max-w-[280px] truncate text-xs text-zinc-300" title={fullText}>
            {r.classes.map((c, i) => (
              <span key={c.id}>
                <button
                  onClick={(e) => { e.stopPropagation(); router.push(`/classes/${c.id}`); }}
                  className="hover:text-orange-400 hover:underline"
                >
                  {c.name}
                </button>
                <span className="text-[10px] text-zinc-500"> ({ROLE_LABELS[c.role] ?? c.role})</span>
                {i < r.classes.length - 1 && <span className="text-zinc-600">, </span>}
              </span>
            ))}
          </div>
        );
      },
    },
    { key: 'createdAt', label: '생성일', render: (r) => new Date(r.createdAt).toLocaleDateString('ko-KR') },
    {
      key: 'actions', label: '',
      render: (r) => (
        <div className="flex items-center gap-1">
          <button onClick={(e) => { e.stopPropagation(); router.push(`/users/${r.id}`); }} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-white" title="상세보기">
            <Eye size={14} />
          </button>
          <button onClick={(e) => { e.stopPropagation(); setDeactivateTarget(r); }} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-yellow-400" title={r.isActive ? '비활성화' : '활성화'}>
            <UserX size={14} />
          </button>
          <button onClick={(e) => { e.stopPropagation(); setResetPwTarget(r); }} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-blue-400" title="비밀번호 초기화">
            <KeyRound size={14} />
          </button>
          <button onClick={(e) => { e.stopPropagation(); setDeleteTarget(r); }} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-red-400" title="삭제">
            <Trash2 size={14} />
          </button>
        </div>
      ),
    },
  ];

  const roleTabs: { key: RoleFilter; label: string }[] = [
    { key: 'all', label: '전체' },
    { key: 'INSTRUCTOR', label: '강사' },
    { key: 'ASSISTANT', label: '보조강사' },
    { key: 'MANAGER', label: '매니저' },
    { key: 'MENTOR', label: '멘토' },
    { key: 'STUDENT', label: '수강생' },
    { key: 'ADMIN', label: '관리자' },
    { key: 'BOT', label: '봇' },
  ];

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="users" />
      <main className="flex-1 p-8">
        <Breadcrumb items={[{ label: '대시보드', href: '/' }, { label: '유저 관리' }]} />
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">유저 관리</h1>
            <p className="mt-1 text-sm text-zinc-500">유저 생성, 역할 관리, 비활성화</p>
          </div>
          <div className="flex gap-2">
            <button onClick={handleExportCSV} className="flex items-center gap-1.5 rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-400 hover:bg-zinc-700 hover:text-white">
              <Download size={14} /> CSV 내보내기
            </button>
            <button onClick={() => setShowCSVModal(true)} className="flex items-center gap-1.5 rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-400 hover:bg-zinc-700 hover:text-white">
              <Upload size={14} /> CSV 가져오기
            </button>
            <button
              onClick={() => setShowCreateModal(true)}
              className="flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-orange-500"
            >
              <Plus size={16} /> 유저 생성
            </button>
          </div>
        </div>

        <div className="mb-4 flex items-center gap-4">
          <div className="flex rounded-lg border border-zinc-800 bg-[#1e1f22]">
            {roleTabs.map((tab) => (
              <button
                key={tab.key}
                onClick={() => setRoleFilter(tab.key)}
                className={`px-4 py-2 text-xs font-medium transition-colors ${
                  roleFilter === tab.key ? 'bg-zinc-700 text-white' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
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
          <div className="w-72">
            <SearchInput value={search} onChange={setSearch} placeholder="이름 또는 이메일 검색..." />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={filtered}
          isLoading={isLoading}
          emptyMessage="유저가 없습니다"
          emptyIcon={Users}
          onRowClick={(r) => router.push(`/users/${r.id}`)}
        />

        {/* Create User Modal */}
        {showCreateModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center">
            <div className="absolute inset-0 bg-black/60" onClick={() => setShowCreateModal(false)} />
            <div className="relative w-full max-w-md rounded-xl border border-zinc-800 bg-[#2c2e35] p-6 shadow-2xl">
              <button onClick={() => setShowCreateModal(false)} className="absolute right-4 top-4 text-zinc-500 hover:text-zinc-300">
                <X size={18} />
              </button>
              <h3 className="mb-5 text-lg font-semibold text-white">새 유저 생성</h3>
              <div className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">이름</label>
                  <input type="text" value={createForm.name} onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">이메일</label>
                  <input type="email" value={createForm.email} onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">비밀번호</label>
                  <input type="password" value={createForm.password} onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">역할</label>
                  <select value={createForm.globalRole} onChange={(e) => setCreateForm({ ...createForm, globalRole: e.target.value })} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none">
                    <option value="USER">일반</option>
                    <option value="ADMIN">관리자</option>
                    <option value="BOT">봇</option>
                  </select>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button onClick={() => setShowCreateModal(false)} className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-700">취소</button>
                  <button onClick={handleCreate} disabled={creating} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-40">
                    {creating ? '생성 중...' : '생성'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* CSV Import Modal */}
        <CSVImportModal
          isOpen={showCSVModal}
          title="유저 CSV 가져오기"
          description="name, email, password, role 컬럼이 포함된 CSV 파일을 업로드하세요. password 미지정 시 기본값 적용."
          requiredColumns={['name', 'email']}
          onImport={handleCSVImport}
          onClose={() => setShowCSVModal(false)}
        />

        {/* Confirm Dialogs */}
        <ConfirmDialog
          isOpen={!!deleteTarget}
          title="유저 삭제"
          message={`'${deleteTarget?.name}' 유저를 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.`}
          confirmText="삭제"
          danger
          requireInput={deleteTarget?.email}
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
        />

        <ConfirmDialog
          isOpen={!!deactivateTarget}
          title={deactivateTarget?.isActive ? '유저 비활성화' : '유저 활성화'}
          message={`'${deactivateTarget?.name}'을(를) ${deactivateTarget?.isActive ? '비활성화' : '활성화'}하시겠습니까?`}
          confirmText={deactivateTarget?.isActive ? '비활성화' : '활성화'}
          danger={deactivateTarget?.isActive ?? false}
          onConfirm={handleDeactivate}
          onCancel={() => setDeactivateTarget(null)}
        />

        <ConfirmDialog
          isOpen={!!resetPwTarget}
          title="비밀번호 초기화"
          message={`'${resetPwTarget?.name}'의 비밀번호를 초기화하시겠습니까?`}
          confirmText="초기화"
          onConfirm={handleResetPassword}
          onCancel={() => setResetPwTarget(null)}
        />
      </main>
    </div>
  );
}
