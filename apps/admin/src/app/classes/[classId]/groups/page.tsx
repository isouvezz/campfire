'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { AdminSidebar } from '@/components/AdminSidebar';
import { Breadcrumb } from '@/components/Breadcrumb';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { Plus, Trash2, Users, Edit2, X, ArrowLeft, UserPlus, UserMinus } from 'lucide-react';

interface GroupItem {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  memberCount: number;
  createdAt: string;
}

interface ClassMember {
  id: string;        // enrollment id
  role: string;
  user: { id: string; name: string; email: string };
}

interface GroupMemberItem { userId: string; name: string; email: string }

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$|^[a-z0-9]$/;

export default function GroupsPage() {
  const router = useRouter();
  const params = useParams<{ classId: string }>();
  const classId = params?.classId ?? '';
  const { toast } = useToast();

  const [className, setClassName] = useState<string>('');
  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [classMembers, setClassMembers] = useState<ClassMember[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Create/edit modal
  const [editTarget, setEditTarget] = useState<GroupItem | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', slug: '', description: '' });
  const [saving, setSaving] = useState(false);

  // Delete
  const [deleteTarget, setDeleteTarget] = useState<GroupItem | null>(null);

  // Member management
  const [memberTarget, setMemberTarget] = useState<GroupItem | null>(null);
  const [groupMembers, setGroupMembers] = useState<GroupMemberItem[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [savingMembers, setSavingMembers] = useState(false);
  const [removingUserId, setRemovingUserId] = useState<string | null>(null);

  const loadClass = useCallback(async () => {
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}`);
      if (res.ok) {
        const json = await res.json();
        setClassName(json.data?.name ?? '');
        setClassMembers(json.data?.enrollments ?? []);
      }
    } catch { /* ignore */ }
  }, [classId]);

  const loadGroups = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}/groups`);
      if (res.ok) {
        const json = await res.json();
        setGroups(json.data ?? []);
      }
    } catch { /* ignore */ }
    setIsLoading(false);
  }, [classId]);

  useEffect(() => {
    if (classId) {
      void loadClass();
      void loadGroups();
    }
  }, [classId, loadClass, loadGroups]);

  const loadGroupMembers = useCallback(async (group: GroupItem) => {
    // Suggestion endpoint은 list만 반환. 멤버 list는 별 endpoint 없으므로 client-side에서
    // groupId로 ID 매칭하기 어렵다. PR γ까지는 admin이 멤버 list를 보려면 별 API 추가 필요.
    // 단순화: 모달 열 때마다 group의 member들을 enrollment 기준으로 필터링하지 않고 전체 처리.
    // 정확한 group member list는 별 API 필요 → 빠르게 추가하자.
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}/groups/${group.id}/members`);
      if (res.ok) {
        const json = await res.json();
        setGroupMembers(json.data ?? []);
      } else {
        setGroupMembers([]);
      }
    } catch { setGroupMembers([]); }
  }, [classId]);

  const handleCreate = async () => {
    if (!form.name.trim() || !form.slug.trim()) return;
    if (!SLUG_RE.test(form.slug.toLowerCase())) {
      toast('슬러그는 영문 소문자·숫자·하이픈만 (양끝은 영숫자)', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}/groups`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: form.name.trim(), slug: form.slug.toLowerCase(), description: form.description.trim() || null }),
      });
      if (res.ok) {
        toast('그룹이 생성되었습니다', 'success');
        setShowCreate(false);
        setForm({ name: '', slug: '', description: '' });
        await loadGroups();
      } else {
        const err = await res.json().catch(() => null) as { error?: { message?: string } } | null;
        toast(err?.error?.message ?? '생성 실패', 'error');
      }
    } catch { toast('생성 실패', 'error'); }
    setSaving(false);
  };

  const handleEdit = async () => {
    if (!editTarget) return;
    if (!form.slug || !SLUG_RE.test(form.slug.toLowerCase())) {
      toast('슬러그 형식 오류', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}/groups/${editTarget.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: form.name.trim(), slug: form.slug.toLowerCase(), description: form.description.trim() || null }),
      });
      if (res.ok) {
        toast('수정되었습니다', 'success');
        setEditTarget(null);
        await loadGroups();
      } else {
        const err = await res.json().catch(() => null) as { error?: { message?: string } } | null;
        toast(err?.error?.message ?? '수정 실패', 'error');
      }
    } catch { toast('수정 실패', 'error'); }
    setSaving(false);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}/groups/${deleteTarget.id}`, { method: 'DELETE' });
      if (res.ok) toast('삭제되었습니다', 'success');
      else toast('삭제 실패', 'error');
    } catch { toast('삭제 실패', 'error'); }
    setDeleteTarget(null);
    await loadGroups();
  };

  const handleAddMembers = async (userIds: string[]) => {
    if (!memberTarget || userIds.length === 0) return;
    setSavingMembers(true);
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}/groups/${memberTarget.id}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userIds }),
      });
      if (res.ok) {
        const json = await res.json();
        toast(`${json.data?.added ?? 0}명 추가됨`, 'success');
        await loadGroupMembers(memberTarget);
        await loadGroups();
      } else toast('추가 실패', 'error');
    } catch { toast('추가 실패', 'error'); }
    setSavingMembers(false);
  };

  const handleRemoveMember = async (userId: string) => {
    if (!memberTarget) return;
    setRemovingUserId(userId);
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}/groups/${memberTarget.id}/members/${userId}`, { method: 'DELETE' });
      if (res.ok) {
        toast('제거되었습니다', 'success');
        await loadGroupMembers(memberTarget);
        await loadGroups();
      } else toast('제거 실패', 'error');
    } catch { toast('제거 실패', 'error'); }
    setRemovingUserId(null);
  };

  const memberIds = new Set(groupMembers.map((m) => m.userId));
  const candidates = classMembers
    .filter((cm) => !memberIds.has(cm.user.id))
    .filter((cm) => {
      if (!memberSearch.trim()) return true;
      const q = memberSearch.toLowerCase();
      return cm.user.name.toLowerCase().includes(q) || cm.user.email.toLowerCase().includes(q);
    });

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="classes" />
      <main className="flex-1 p-8">
        <Breadcrumb items={[
          { label: '대시보드', href: '/' },
          { label: '클래스 관리', href: '/classes' },
          { label: className || '...', href: `/classes/${classId}` },
          { label: '그룹' },
        ]} />

        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={() => router.push(`/classes/${classId}`)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-white">
              <ArrowLeft size={16} />
            </button>
            <div>
              <h1 className="text-2xl font-bold text-white">그룹 관리</h1>
              <p className="mt-1 text-sm text-zinc-500">@@슬러그로 멘션해 그룹 멤버에 일괄 알림</p>
            </div>
          </div>
          <button
            onClick={() => { setForm({ name: '', slug: '', description: '' }); setShowCreate(true); }}
            className="flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500"
          >
            <Plus size={14} /> 그룹 생성
          </button>
        </div>

        {isLoading ? (
          <div className="grid gap-3 md:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-zinc-800/50" />)}
          </div>
        ) : groups.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-700 py-20">
            <Users size={32} className="mb-3 text-zinc-600" />
            <p className="text-sm text-zinc-500">아직 그룹이 없습니다. 그룹을 만들고 멤버를 추가해보세요.</p>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {groups.map((g) => (
              <div key={g.id} className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-4 hover:border-zinc-700">
                <div className="mb-2 flex items-start justify-between">
                  <div>
                    <div className="font-semibold text-white">{g.name}</div>
                    <div className="font-mono text-[11px] text-orange-400">@@{g.slug}</div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => { setMemberTarget(g); void loadGroupMembers(g); }}
                      className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-blue-400"
                      title="멤버 관리"
                    >
                      <Users size={14} />
                    </button>
                    <button
                      onClick={() => { setEditTarget(g); setForm({ name: g.name, slug: g.slug, description: g.description ?? '' }); }}
                      className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-white"
                      title="편집"
                    >
                      <Edit2 size={14} />
                    </button>
                    <button
                      onClick={() => setDeleteTarget(g)}
                      className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-red-400"
                      title="삭제"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                {g.description && <p className="text-xs text-zinc-400">{g.description}</p>}
                <div className="mt-3 text-xs text-zinc-500">멤버 {g.memberCount}명</div>
              </div>
            ))}
          </div>
        )}

        {/* Create / Edit modal (재사용) */}
        {(showCreate || editTarget) && (
          <div className="fixed inset-0 z-50 flex items-center justify-center">
            <div className="absolute inset-0 bg-black/60" onClick={() => { setShowCreate(false); setEditTarget(null); }} />
            <div className="relative w-full max-w-md rounded-xl border border-zinc-800 bg-[#2c2e35] p-6">
              <button onClick={() => { setShowCreate(false); setEditTarget(null); }} className="absolute right-4 top-4 text-zinc-500 hover:text-zinc-300">
                <X size={18} />
              </button>
              <h3 className="mb-5 text-lg font-semibold text-white">{editTarget ? '그룹 편집' : '새 그룹 생성'}</h3>
              <div className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">이름</label>
                  <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={40} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white" placeholder="예: 1조" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">슬러그 (멘션용 — @@슬러그)</label>
                  <input type="text" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} maxLength={40} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-sm text-white" placeholder="cohort7-team1" />
                  <p className="mt-1 text-[10px] text-zinc-600">영문 소문자·숫자·하이픈만 (양끝은 영숫자), 1~40자</p>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">설명 (선택)</label>
                  <input type="text" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={200} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white" />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button onClick={() => { setShowCreate(false); setEditTarget(null); }} className="rounded-lg px-4 py-2 text-sm text-zinc-400 hover:text-white">취소</button>
                  <button
                    onClick={editTarget ? handleEdit : handleCreate}
                    disabled={saving || !form.name.trim() || !form.slug.trim()}
                    className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-40"
                  >
                    {saving ? '저장 중...' : (editTarget ? '저장' : '생성')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Member management modal */}
        {memberTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center">
            <div className="absolute inset-0 bg-black/60" onClick={() => setMemberTarget(null)} />
            <div className="relative w-full max-w-2xl rounded-xl border border-zinc-800 bg-[#2c2e35] p-6">
              <button onClick={() => setMemberTarget(null)} className="absolute right-4 top-4 text-zinc-500 hover:text-zinc-300">
                <X size={18} />
              </button>
              <h3 className="mb-1 text-lg font-semibold text-white">{memberTarget.name} 멤버 관리</h3>
              <p className="mb-4 font-mono text-xs text-orange-400">@@{memberTarget.slug}</p>

              <div className="grid grid-cols-2 gap-4">
                {/* 현재 멤버 */}
                <div>
                  <h4 className="mb-2 text-xs font-medium text-zinc-400">현재 멤버 ({groupMembers.length})</h4>
                  <div className="max-h-80 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-900/40">
                    {groupMembers.length === 0 ? (
                      <p className="py-6 text-center text-xs text-zinc-600">멤버 없음</p>
                    ) : (
                      groupMembers.map((m) => (
                        <div key={m.userId} className="flex items-center justify-between border-b border-zinc-800/40 px-3 py-2 last:border-b-0">
                          <div className="min-w-0">
                            <div className="truncate text-sm text-white">{m.name}</div>
                            <div className="truncate text-[10px] text-zinc-500">{m.email}</div>
                          </div>
                          <button onClick={() => handleRemoveMember(m.userId)} disabled={removingUserId === m.userId} className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-40" title="제거">
                            <UserMinus size={13} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* 추가 가능 */}
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <h4 className="text-xs font-medium text-zinc-400">추가 ({candidates.length})</h4>
                  </div>
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="이름·이메일 검색"
                    className="mb-2 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-white"
                  />
                  <div className="max-h-72 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-900/40">
                    {candidates.length === 0 ? (
                      <p className="py-6 text-center text-xs text-zinc-600">없음</p>
                    ) : (
                      candidates.map((cm) => (
                        <div key={cm.user.id} className="flex items-center justify-between border-b border-zinc-800/40 px-3 py-2 last:border-b-0">
                          <div className="min-w-0">
                            <div className="truncate text-sm text-white">{cm.user.name}</div>
                            <div className="truncate text-[10px] text-zinc-500">{cm.user.email} · {cm.role}</div>
                          </div>
                          <button
                            onClick={() => void handleAddMembers([cm.user.id])}
                            disabled={savingMembers}
                            className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-green-400 disabled:opacity-40"
                            title="추가"
                          >
                            <UserPlus size={13} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        <ConfirmDialog
          isOpen={!!deleteTarget}
          title="그룹 삭제"
          message={`"${deleteTarget?.name}" 그룹을 삭제하시겠습니까? 멤버 매핑은 함께 삭제되며 기존 메시지의 그룹 멘션은 "삭제된 그룹"으로 표시됩니다.`}
          confirmText="삭제"
          danger
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      </main>
    </div>
  );
}
