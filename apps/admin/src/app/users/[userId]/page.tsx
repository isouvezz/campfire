'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { AdminSidebar } from '@/components/AdminSidebar';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Breadcrumb } from '@/components/Breadcrumb';
import { Save, KeyRound, Plus, X } from 'lucide-react';
import { ROLE_LABELS, CLASS_ROLES } from '@/lib/constants';
import { useToast } from '@/components/Toast';
import {
  GLOBAL_ROLE_OPTIONS,
  buildAddEnrollmentBody,
  buildRemoveEnrollmentBody,
  buildUpdateProfileBody,
  extractTemporaryPassword,
  filterAvailableClasses,
  formatMessageCount,
  formatSessionCount,
  formatTotalMinutes,
  getEnrollmentRoleBadgeClass,
  type EnrollmentEntry,
} from './_lib';
import {
  extractErrorMessage,
  getRoleBadgeClass,
  getRoleLabel,
  getStatusBadgeClass,
  getStatusLabel,
} from '../_lib';

interface UserDetail {
  id: string;
  name: string;
  email: string;
  globalRole: string;
  isActive: boolean;
  createdAt: string;
  enrollments: EnrollmentEntry[];
}

interface ActivityStats {
  messages?: { last7Days: number; last30Days: number };
  attendance?: { totalSessions: number; totalDurationSeconds: number };
  [key: string]: unknown;
}

export default function UserDetailPage() {
  const params = useParams();
  const userId = params['userId'] as string;

  const [user, setUser] = useState<UserDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState('');
  const [saving, setSaving] = useState(false);
  const [showResetPw, setShowResetPw] = useState(false);
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const [activity, setActivity] = useState<ActivityStats | null>(null);
  const [activityError, setActivityError] = useState<string | null>(null);

  // Add to class
  const [addClassId, setAddClassId] = useState('');
  const [addClassRole, setAddClassRole] = useState('STUDENT');
  const [addingClass, setAddingClass] = useState(false);
  const [removeEnrollmentId, setRemoveEnrollmentId] = useState<string | null>(null);
  const [allClasses, setAllClasses] = useState<{ id: string; name: string }[]>([]);
  const { toast } = useToast();

  const loadUser = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`/admin/api/v1/admin/users/${userId}`);
      if (res.ok) {
        const json = await res.json();
        const data = json.data;
        setUser(data);
        setEditName(data.name);
        setEditEmail(data.email);
        setEditRole(data.globalRole);
      }
    } catch { /* ignore */ }
    setIsLoading(false);
  }, [userId]);

  const loadActivity = useCallback(async () => {
    setActivityError(null);
    try {
      const res = await fetch(`/admin/api/v1/admin/users/${userId}/activity`);
      if (res.ok) {
        const json = await res.json();
        setActivity(json.data ?? null);
      } else {
        setActivityError(`활동 데이터를 불러오지 못했습니다 (HTTP ${res.status})`);
      }
    } catch {
      setActivityError('네트워크 오류로 활동 데이터를 불러오지 못했습니다');
    }
  }, [userId]);

  useEffect(() => { loadUser(); loadActivity(); }, [loadUser, loadActivity]);

  // Load all classes for dropdown
  useEffect(() => {
    async function loadClasses() {
      try {
        const res = await fetch('/admin/api/v1/admin/classes');
        if (res.ok) {
          const json = await res.json();
          setAllClasses((json.data ?? []).map((c: { id: string; name: string }) => ({ id: c.id, name: c.name })));
        }
      } catch { /* ignore */ }
    }
    loadClasses();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/admin/api/v1/admin/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildUpdateProfileBody({ name: editName, email: editEmail, globalRole: editRole })),
      });
      if (res.ok) {
        toast('저장되었습니다', 'success');
        await loadUser();
      } else {
        const json = await res.json().catch(() => null);
        toast(extractErrorMessage(json, '저장 실패'), 'error');
      }
    } catch { toast('저장 실패', 'error'); }
    setSaving(false);
  };

  const handleResetPassword = async () => {
    try {
      const res = await fetch(`/admin/api/v1/admin/users/${userId}/reset-password`, { method: 'POST' });
      if (res.ok) {
        const json = await res.json();
        setTempPassword(extractTemporaryPassword(json));
        toast('임시 비밀번호가 생성되었습니다', 'success');
      } else {
        toast('초기화 실패', 'error');
      }
    } catch { toast('초기화 실패', 'error'); }
    setShowResetPw(false);
  };

  const handleAddToClass = async () => {
    const body = buildAddEnrollmentBody({ classId: addClassId, role: addClassRole });
    if (!body) return;
    setAddingClass(true);
    try {
      const res = await fetch(`/admin/api/v1/admin/users/${userId}/enrollments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        toast('클래스에 등록했습니다', 'success');
        setAddClassId('');
        await loadUser();
      } else {
        toast('등록 실패', 'error');
      }
    } catch { toast('등록 실패', 'error'); }
    setAddingClass(false);
  };

  const handleRemoveEnrollment = async () => {
    if (!removeEnrollmentId) return;
    // removeEnrollmentId is the classId for API compatibility
    try {
      const res = await fetch(`/admin/api/v1/admin/users/${userId}/enrollments`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildRemoveEnrollmentBody(removeEnrollmentId)),
      });
      if (res.ok) toast('클래스 등록을 해제했습니다', 'success');
      else toast('해제 실패', 'error');
    } catch { toast('해제 실패', 'error'); }
    setRemoveEnrollmentId(null);
    await loadUser();
  };

  if (isLoading) {
    return (
      <div className="flex min-h-screen bg-zinc-950">
        <AdminSidebar active="users" />
        <main className="flex-1 p-8">
          <div className="animate-pulse space-y-4">
            <div className="h-8 w-48 rounded bg-zinc-800" />
            <div className="h-64 rounded-xl bg-zinc-800/50" />
          </div>
        </main>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen bg-zinc-950">
        <AdminSidebar active="users" />
        <main className="flex flex-1 items-center justify-center">
          <p className="text-zinc-500">유저를 찾을 수 없습니다</p>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="users" />
      <main className="flex-1 p-8">
        <Breadcrumb items={[{ label: '대시보드', href: '/' }, { label: '유저 관리', href: '/users' }, { label: user.name }]} />

        <div className="mb-6">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-white">{user.name}</h1>
            <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${getRoleBadgeClass(user.globalRole)}`}>
              {user.globalRole}
            </span>
          </div>
          <p className="mt-1 text-sm text-zinc-500">{user.email}</p>
        </div>

        {/* Profile Section */}
        <div className="mb-6 rounded-xl border border-zinc-800 bg-[#2c2e35] p-6">
          <h3 className="mb-4 text-sm font-semibold text-white">프로필 수정</h3>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="mb-1 block text-xs text-zinc-500">이름</label>
              <input type="text" value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none" />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-500">이메일</label>
              <input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none" />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-500">역할</label>
              <select value={editRole} onChange={(e) => setEditRole(e.target.value)} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none">
                {GLOBAL_ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-500">상태</label>
              <div className={`inline-block rounded-full px-2.5 py-1 text-xs font-medium ${getStatusBadgeClass(user.isActive)}`}>
                {getStatusLabel(user.isActive)}
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2">
            <button onClick={handleSave} disabled={saving} className="flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-40">
              <Save size={14} /> {saving ? '저장 중...' : '저장'}
            </button>
            <button onClick={() => setShowResetPw(true)} className="flex items-center gap-1.5 rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-400 hover:bg-zinc-700 hover:text-blue-400">
              <KeyRound size={14} /> 비밀번호 초기화
            </button>
          </div>
          {tempPassword && (
            <div className="mt-3 flex items-center gap-3 rounded-lg bg-green-950/30 border border-green-800/30 px-4 py-3">
              <KeyRound size={16} className="text-green-400 shrink-0" />
              <div>
                <p className="text-xs text-green-400">임시 비밀번호가 생성되었습니다</p>
                <p className="mt-0.5 font-mono text-sm text-white select-all">{tempPassword}</p>
              </div>
              <button onClick={() => setTempPassword(null)} className="ml-auto text-zinc-500 hover:text-zinc-300"><X size={14} /></button>
            </div>
          )}
        </div>

        {/* Class Enrollments */}
        <div className="mb-6 rounded-xl border border-zinc-800 bg-[#2c2e35] p-6">
          <h3 className="mb-4 text-sm font-semibold text-white">클래스 등록 ({user.enrollments.length})</h3>
          <div className="mb-4 flex gap-3">
            <select value={addClassId} onChange={(e) => setAddClassId(e.target.value)} className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none">
              <option value="">클래스 선택...</option>
              {filterAvailableClasses(allClasses, user.enrollments).map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <select value={addClassRole} onChange={(e) => setAddClassRole(e.target.value)} className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none">
              {CLASS_ROLES.map((r) => (
                <option key={r} value={r}>{ROLE_LABELS[r]}</option>
              ))}
            </select>
            <button onClick={handleAddToClass} disabled={addingClass || !addClassId.trim()} className="flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-40">
              <Plus size={14} /> 추가
            </button>
          </div>
          <div className="space-y-2">
            {user.enrollments.map((e) => (
              <div key={e.id} className="flex items-center justify-between rounded-lg border border-zinc-800/50 bg-zinc-900 px-4 py-2.5">
                <div className="flex items-center gap-3">
                  <span className="text-sm font-medium text-white">{e.class.name}</span>
                  <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${getEnrollmentRoleBadgeClass(e.role)}`}>
                    {getRoleLabel(e.role)}
                  </span>
                </div>
                <button onClick={() => setRemoveEnrollmentId(e.class.id)} className="rounded p-1 text-zinc-500 hover:text-red-400">
                  <X size={14} />
                </button>
              </div>
            ))}
            {user.enrollments.length === 0 && <p className="py-4 text-center text-sm text-zinc-600">등록된 클래스가 없습니다</p>}
          </div>
        </div>

        {/* Activity Section */}
        <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-6">
          <h3 className="mb-4 text-sm font-semibold text-white">활동 요약</h3>
          {activityError ? (
            <div className="rounded-lg border border-red-700/50 bg-red-950/40 px-4 py-3 text-sm text-red-300">
              {activityError}
            </div>
          ) : activity ? (
            <div className="grid grid-cols-3 gap-4">
              <div className="rounded-lg border border-zinc-700 bg-zinc-900 p-4">
                <div className="text-xs text-zinc-500">메시지 (30일)</div>
                <div className="mt-1 text-2xl font-bold text-white">{formatMessageCount(activity.messages?.last30Days)}</div>
              </div>
              <div className="rounded-lg border border-zinc-700 bg-zinc-900 p-4">
                <div className="text-xs text-zinc-500">출석 횟수</div>
                <div className="mt-1 text-2xl font-bold text-white">{formatSessionCount(activity.attendance?.totalSessions)}</div>
              </div>
              <div className="rounded-lg border border-zinc-700 bg-zinc-900 p-4">
                <div className="text-xs text-zinc-500">총 접속 시간 (분)</div>
                <div className="mt-1 text-2xl font-bold text-white">{formatTotalMinutes(activity.attendance?.totalDurationSeconds)}</div>
              </div>
            </div>
          ) : (
            <p className="text-sm text-zinc-600">활동 데이터를 불러오는 중...</p>
          )}
        </div>

        {/* Dialogs */}
        <ConfirmDialog
          isOpen={showResetPw}
          title="비밀번호 초기화"
          message={`'${user.name}'의 비밀번호를 초기화하시겠습니까?`}
          confirmText="초기화"
          onConfirm={handleResetPassword}
          onCancel={() => setShowResetPw(false)}
        />

        <ConfirmDialog
          isOpen={!!removeEnrollmentId}
          title="클래스 등록 해제"
          message="이 클래스에서 유저를 제거하시겠습니까?"
          confirmText="제거"
          danger
          onConfirm={handleRemoveEnrollment}
          onCancel={() => setRemoveEnrollmentId(null)}
        />
      </main>
    </div>
  );
}
