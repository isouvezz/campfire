'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { DataTable, type Column } from '@/components/DataTable';
import { SearchInput } from '@/components/SearchInput';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Breadcrumb } from '@/components/Breadcrumb';
import { Users, Plus, Upload, Download, Eye, UserX, KeyRound, Trash2, X } from 'lucide-react';
import { CSVImportModal, downloadCSV } from '@/components/CSVImportModal';
import { useToast } from '@/components/Toast';
import {
  ROLE_TABS,
  buildBulkImportPayload,
  buildExportFilename,
  buildExportRow,
  buildUsersQuery,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
  extractErrorMessage,
  formatClassesText,
  formatCreatedAtKR,
  getRoleBadgeClass,
  getRoleLabel,
  getStatusBadgeClass,
  getStatusLabel,
  type RoleFilter,
  type UserItem,
} from './_lib';

interface ClassOption { id: string; name: string }

function UsersPageInner() {
  const router = useRouter();
  useSession(); // mounted for session refresh side-effects
  // 필터·검색·페이지네이션은 URL 쿼리(?keyword=&classid=&role=&page=&size=)가 단일 소스 — 북마크·공유 가능.
  const searchParams = useSearchParams();
  const roleFilter: RoleFilter = (searchParams.get('role') as RoleFilter) || 'all';
  const classFilter = searchParams.get('classid') || 'all';
  const keyword = searchParams.get('keyword') || '';
  const page = Math.max(parseInt(searchParams.get('page') ?? '1', 10) || 1, 1);
  const size = Math.min(Math.max(parseInt(searchParams.get('size') ?? String(DEFAULT_PAGE_SIZE), 10) || DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);

  const [users, setUsers] = useState<UserItem[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isExporting, setIsExporting] = useState(false);

  // URL 파라미터 갱신(history 미오염 위해 replace). 필터/검색/크기 변경 시 resetPage=true로 page를 1로.
  const setParams = useCallback((partial: Record<string, string | undefined>, resetPage = false) => {
    const sp = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(partial)) {
      if (!v || v === 'all') sp.delete(k); else sp.set(k, v);
    }
    if (resetPage) sp.delete('page');
    const qs = sp.toString();
    router.replace(qs ? `/users?${qs}` : '/users', { scroll: false });
  }, [searchParams, router]);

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

  const loadUsers = useCallback(async (): Promise<boolean> => {
    setIsLoading(true);
    let ok = false;
    try {
      const qs = buildUsersQuery({ roleFilter, classFilter, keyword, page, size });
      const res = await fetch(`/admin/api/v1/admin/users${qs ? `?${qs}` : ''}`);
      if (res.ok) {
        ok = true;
        const json = await res.json();
        setUsers(json.data ?? []);
        setTotal(json.pagination?.total ?? 0);
        setTotalPages(json.pagination?.totalPages ?? 1);
      }
    } catch { /* ignore */ }
    setIsLoading(false);
    return ok;
  }, [roleFilter, classFilter, keyword, page, size]);

  // 클래스 목록은 한 번만 로드. ref 가드로 filter 변경 시마다 재요청하지 않게 한다.
  const classesBootstrappedRef = useRef(false);
  const loadClasses = useCallback(async () => {
    if (classesBootstrappedRef.current) return;
    try {
      const res = await fetch('/admin/api/v1/admin/classes');
      if (res.ok) {
        classesBootstrappedRef.current = true;
        const json = await res.json();
        setClasses((json.data ?? []).map((c: ClassOption) => ({ id: c.id, name: c.name })));
      }
    } catch { /* ignore */ }
  }, []);

  // hotfix 2026-05-10: prod의 /admin/api/auth/session 400 응답 → status가 'loading' 머물거나
  // 'authenticated' 도달 안 함 → useSession 게이트가 fetch 안 실행, 페이지 영구 스켈레톤.
  // 게이트 제거하고 mount-once fetch 복원 (PR #175 이전 동작).
  useEffect(() => {
    (async () => {
      const ok = await loadUsers();
      if (ok) await loadClasses();
    })();
  }, [loadUsers, loadClasses]);

  // 로드 후 page가 범위를 벗어나면(스테일 URL ?page=99·마지막 행 삭제로 페이지 수 감소) 마지막 페이지로 보정
  // → 빈 페이지에 갇히지 않게 한다.
  useEffect(() => {
    if (!isLoading && page > totalPages) {
      setParams({ page: totalPages > 1 ? String(totalPages) : undefined });
    }
  }, [isLoading, page, totalPages, setParams]);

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
        const err = await res.json().catch(() => null);
        toast(extractErrorMessage(err, '생성 실패'), 'error');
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
        const err = await res.json().catch(() => null);
        toast(extractErrorMessage(err, '삭제 실패'), 'error');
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
        const err = await res.json().catch(() => null);
        toast(extractErrorMessage(err, '처리 실패'), 'error');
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
      body: JSON.stringify(buildBulkImportPayload(rows)),
    });
    const json = await res.json();
    if (res.ok) {
      await loadUsers();
      return { success: json.data?.created ?? 0, failed: json.data?.failed ?? 0, errors: json.data?.errors };
    }
    return { success: 0, failed: rows.length, errors: [extractErrorMessage(json, '요청 실패')] };
  };

  const handleExportCSV = async () => {
    // 화면은 페이지 단위라 현재 페이지만 갖고 있음 → 현재 필터의 전체 사용자를 페이지 순회로 모아 내보낸다.
    // 한 페이지라도 실패하면 부분 파일을 내려주지 않고 에러로 중단(절단된 CSV를 '완료'로 오인 방지).
    if (isExporting) return;
    setIsExporting(true);
    try {
      const all: UserItem[] = [];
      for (let p = 1; p <= 1000; p++) {
        const qs = buildUsersQuery({ roleFilter, classFilter, keyword, page: p, size: MAX_PAGE_SIZE });
        const res = await fetch(`/admin/api/v1/admin/users${qs ? `?${qs}` : ''}`);
        if (!res.ok) throw new Error('export-page-failed');
        const json = await res.json();
        const totalPages = json.pagination?.totalPages;
        if (typeof totalPages !== 'number') throw new Error('export-bad-response');
        all.push(...(json.data ?? []));
        if (p >= totalPages) break;
      }
      if (all.length === 0) { toast('내보낼 데이터가 없습니다', 'error'); return; }
      downloadCSV(all.map(buildExportRow), buildExportFilename(classFilter));
      toast(`CSV 내보내기 완료 (${all.length}명)`, 'success');
    } catch {
      toast('CSV 내보내기 실패 — 일부만 불러와 파일을 만들지 않았습니다. 다시 시도해 주세요.', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const columns: Column<UserItem>[] = [
    { key: 'name', label: '이름', render: (r) => <span className="font-medium text-white">{r.name}</span> },
    { key: 'email', label: '이메일', render: (r) => <span className="text-zinc-400">{r.email}</span> },
    {
      key: 'globalRole', label: '역할',
      render: (r) => (
        <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${getRoleBadgeClass(r.globalRole)}`}>
          {getRoleLabel(r.globalRole)}
        </span>
      ),
    },
    {
      key: 'isActive', label: '상태',
      render: (r) => (
        <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${getStatusBadgeClass(r.isActive)}`}>
          {getStatusLabel(r.isActive)}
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
                <span className="text-[10px] text-zinc-500"> ({getRoleLabel(c.role)})</span>
                {i < r.classes.length - 1 && <span className="text-zinc-600">, </span>}
              </span>
            ))}
          </div>
        );
      },
    },
    { key: 'createdAt', label: '생성일', render: (r) => formatCreatedAtKR(r.createdAt) },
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
            <button onClick={handleExportCSV} disabled={isExporting} className="flex items-center gap-1.5 rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-400 hover:bg-zinc-700 hover:text-white disabled:opacity-40 disabled:hover:bg-transparent">
              <Download size={14} /> {isExporting ? '내보내는 중...' : 'CSV 내보내기'}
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
            {ROLE_TABS.map((tab) => (
              <button
                key={tab.key}
                onClick={() => setParams({ role: tab.key }, true)}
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
            onChange={(e) => setParams({ classid: e.target.value }, true)}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none"
          >
            <option value="all">전체 클래스</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <div className="w-72">
            <SearchInput value={keyword} onChange={(v) => setParams({ keyword: v }, true)} placeholder="이름 또는 이메일 검색..." />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={filtered}
          isLoading={isLoading}
          emptyMessage="유저가 없습니다"
          emptyIcon={Users}
          onRowClick={(r) => router.push(`/users/${r.id}`)}
          // 페이지네이션은 서버/URL이 단일 소스 — DataTable 내부 클라 페이저(기본 20)를 끈다(이중 페이저 방지).
          pageSize={size}
        />

        {/* 페이지네이션 — 전체 수 + 페이지 이동 + 페이지 크기 (상태는 URL ?page=&size=) */}
        <div className="mt-4 flex items-center justify-between text-sm text-zinc-400">
          <div>
            전체 <span className="font-medium text-white">{total}</span>명
            {totalPages > 1 && <span className="ml-2 text-zinc-500">· {page} / {totalPages} 페이지</span>}
          </div>
          <div className="flex items-center gap-3">
            <select
              value={size}
              onChange={(e) => setParams({ size: e.target.value === String(DEFAULT_PAGE_SIZE) ? undefined : e.target.value }, true)}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-white focus:border-zinc-500 focus:outline-none"
              aria-label="페이지 크기"
            >
              {PAGE_SIZE_OPTIONS.map((s) => (
                <option key={s} value={s}>{s}개씩</option>
              ))}
            </select>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setParams({ page: page - 1 <= 1 ? undefined : String(page - 1) })}
                disabled={page <= 1}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-700 disabled:opacity-40 disabled:hover:bg-transparent"
              >
                이전
              </button>
              <button
                onClick={() => setParams({ page: String(page + 1) })}
                disabled={page >= totalPages}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-700 disabled:opacity-40 disabled:hover:bg-transparent"
              >
                다음
              </button>
            </div>
          </div>
        </div>

        {/* Create User Modal */}
        {showCreateModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center">
            <div className="absolute inset-0 bg-black/60" onClick={() => setShowCreateModal(false)} />
            <div className="relative w-full max-w-md rounded-xl border border-zinc-800 bg-[#2c2e35] p-6 shadow-2xl">
              <button onClick={() => setShowCreateModal(false)} className="absolute right-4 top-4 text-zinc-500 hover:text-zinc-300">
                <X size={18} />
              </button>
              <h3 className="mb-5 text-lg font-semibold text-white">새 유저 생성</h3>
              <form onSubmit={(e) => { e.preventDefault(); handleCreate(); }} className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">이름</label>
                  <input required type="text" value={createForm.name} onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">이메일</label>
                  <input required type="email" value={createForm.email} onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">비밀번호</label>
                  <input required type="password" value={createForm.password} onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none" />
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
                  <button type="button" onClick={() => setShowCreateModal(false)} className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-700">취소</button>
                  <button type="submit" disabled={creating} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-40">
                    {creating ? '생성 중...' : '생성'}
                  </button>
                </div>
              </form>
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

// useSearchParams는 Suspense 경계가 필요(App Router 빌드 요건) → 래핑.
export default function UsersPage() {
  return (
    <Suspense fallback={null}>
      <UsersPageInner />
    </Suspense>
  );
}
