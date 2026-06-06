'use client';

import { useCallback, useEffect, useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import { Plus, Trash2, Users, Edit2, X, UserPlus, UserMinus } from 'lucide-react';
import { ROLE_LABELS, type ClassRole } from '@campfire/shared';

interface GroupItem {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  memberCount: number;
  createdAt: string;
}

interface ClassMember {
  userId: string;
  name: string;
  email: string;
  role: string;
}

interface GroupMemberItem { userId: string; name: string; email: string }

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$|^[a-z0-9]$/;

/** 클래스 설정 모달의 그룹 탭. 기존 `/classes/[classId]/groups` 페이지 컨텐츠를 모달 컬럼에 맞게 이식.
 *  서버 가드(`/api/v1/classes/[classId]/groups`)가 권한을 검증 — 학생은 403으로 빈 상태. */
export function GroupsTab({ classId }: { classId: string }) {
  const { toast } = useToast();

  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [classMembers, setClassMembers] = useState<ClassMember[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);

  const [editTarget, setEditTarget] = useState<GroupItem | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', slug: '', description: '' });
  const [saving, setSaving] = useState(false);

  const [memberTarget, setMemberTarget] = useState<GroupItem | null>(null);
  const [groupMembers, setGroupMembers] = useState<GroupMemberItem[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [savingMembers, setSavingMembers] = useState(false);

  // Esc closes only the innermost nested overlay, not the parent ClassSettingsModal
  useEffect(() => {
    if (!showCreate && !editTarget) return;
    function handler(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setShowCreate(false);
        setEditTarget(null);
      }
    }
    document.addEventListener('keydown', handler, true);
    return () => document.removeEventListener('keydown', handler, true);
  }, [showCreate, editTarget]);

  useEffect(() => {
    if (!memberTarget) return;
    function handler(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMemberTarget(null);
      }
    }
    document.addEventListener('keydown', handler, true);
    return () => document.removeEventListener('keydown', handler, true);
  }, [memberTarget]);

  const loadClassMembers = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/classes/${classId}/members`);
      if (res.ok) {
        const json = await res.json();
        setClassMembers(json.data ?? []);
      }
    } catch { /* ignore */ }
  }, [classId]);

  const loadGroups = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/groups`);
      if (res.ok) {
        const json = await res.json();
        setGroups(json.data ?? []);
      } else if (res.status === 403) {
        setAccessDenied(true);
      }
    } catch { /* ignore */ }
    setIsLoading(false);
  }, [classId]);

  useEffect(() => {
    if (classId) {
      void loadClassMembers();
      void loadGroups();
    }
  }, [classId, loadClassMembers, loadGroups]);

  const loadGroupMembers = useCallback(async (group: GroupItem) => {
    try {
      const res = await fetch(`/api/v1/classes/${classId}/groups/${group.id}/members`);
      if (res.ok) {
        const json = await res.json();
        setGroupMembers(json.data ?? []);
      } else setGroupMembers([]);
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
      const res = await fetch(`/api/v1/classes/${classId}/groups`, {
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
      const res = await fetch(`/api/v1/classes/${classId}/groups/${editTarget.id}`, {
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

  const handleDelete = async (group: GroupItem) => {
    if (!confirm(`"${group.name}" 그룹을 삭제하시겠습니까? 멤버 매핑은 함께 삭제되며 기존 메시지의 그룹 멘션은 "삭제된 그룹"으로 표시됩니다.`)) return;
    try {
      const res = await fetch(`/api/v1/classes/${classId}/groups/${group.id}`, { method: 'DELETE' });
      if (res.ok) toast('삭제되었습니다', 'success');
      else toast('삭제 실패', 'error');
    } catch { toast('삭제 실패', 'error'); }
    await loadGroups();
  };

  const handleAddMember = async (userId: string) => {
    if (!memberTarget) return;
    setSavingMembers(true);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/groups/${memberTarget.id}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userIds: [userId] }),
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
    setSavingMembers(true);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/groups/${memberTarget.id}/members/${userId}`, { method: 'DELETE' });
      if (res.ok) {
        toast('제거되었습니다', 'success');
        await loadGroupMembers(memberTarget);
        await loadGroups();
      } else toast('제거 실패', 'error');
    } catch { toast('제거 실패', 'error'); }
    setSavingMembers(false);
  };

  if (accessDenied) {
    return (
      <div className="py-10 text-center text-sm text-muted-foreground">
        강사 또는 관리자만 접근할 수 있습니다.
      </div>
    );
  }

  const memberIds = new Set(groupMembers.map((m) => m.userId));
  const candidates = classMembers
    .filter((cm) => !memberIds.has(cm.userId))
    .filter((cm) => {
      if (!memberSearch.trim()) return true;
      const q = memberSearch.toLowerCase();
      return cm.name.toLowerCase().includes(q) || cm.email.toLowerCase().includes(q);
    });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-hover-foreground">그룹 관리</p>
          <p className="mt-0.5 text-xs text-subtle-foreground">@@슬러그로 멘션해 그룹 멤버에게 알림</p>
        </div>
        <button
          onClick={() => { setForm({ name: '', slug: '', description: '' }); setShowCreate(true); }}
          className="flex items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-orange-500"
        >
          <Plus size={13} /> 그룹 생성
        </button>
      </div>

      {isLoading ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-20 animate-pulse rounded-lg bg-hover/50" />)}
        </div>
      ) : groups.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-control py-12">
          <Users size={28} className="mb-2 text-faint-foreground" />
          <p className="text-xs text-subtle-foreground">아직 그룹이 없습니다. 그룹을 만들고 멤버를 추가해보세요.</p>
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {groups.map((g) => (
            <div key={g.id} className="rounded-lg border border-hover bg-modal/40 p-3">
              <div className="mb-1.5 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-foreground-strong">{g.name}</div>
                  <div className="truncate font-mono text-[11px] text-orange-400">@@{g.slug}</div>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    onClick={() => { setMemberTarget(g); void loadGroupMembers(g); }}
                    className="rounded p-1 text-subtle-foreground hover:bg-control hover:text-blue-400"
                    title="멤버 관리"
                  >
                    <Users size={13} />
                  </button>
                  <button
                    onClick={() => { setEditTarget(g); setForm({ name: g.name, slug: g.slug, description: g.description ?? '' }); }}
                    className="rounded p-1 text-subtle-foreground hover:bg-control hover:text-foreground-strong"
                    title="편집"
                  >
                    <Edit2 size={13} />
                  </button>
                  <button
                    onClick={() => handleDelete(g)}
                    className="rounded p-1 text-subtle-foreground hover:bg-control hover:text-red-400"
                    title="삭제"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
              {g.description && <p className="line-clamp-2 text-[11px] text-muted-foreground">{g.description}</p>}
              <div className="mt-2 text-[11px] text-subtle-foreground">멤버 {g.memberCount}명</div>
            </div>
          ))}
        </div>
      )}

      {(showCreate || editTarget) && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center">
          <div className="absolute inset-0 bg-black/60" onClick={() => { setShowCreate(false); setEditTarget(null); }} />
          <div role="dialog" aria-modal="true" aria-label={editTarget ? '그룹 편집' : '새 그룹 생성'} className="relative w-full max-w-md rounded-xl border border-hover bg-surface-panel p-6">
            <button onClick={() => { setShowCreate(false); setEditTarget(null); }} className="absolute right-4 top-4 text-subtle-foreground hover:text-hover-foreground">
              <X size={18} />
            </button>
            <h3 className="mb-5 text-lg font-semibold text-foreground-strong">{editTarget ? '그룹 편집' : '새 그룹 생성'}</h3>
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-xs text-subtle-foreground">이름</label>
                <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={40} className="w-full rounded-lg border border-control bg-modal px-3 py-2 text-sm text-foreground-strong" placeholder="예: 1조" />
              </div>
              <div>
                <label className="mb-1 block text-xs text-subtle-foreground">슬러그 (멘션용 — @@슬러그)</label>
                <input type="text" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} maxLength={40} className="w-full rounded-lg border border-control bg-modal px-3 py-2 font-mono text-sm text-foreground-strong" placeholder="cohort7-team1" />
                <p className="mt-1 text-[10px] text-faint-foreground">영문 소문자·숫자·하이픈만 (양끝 영숫자), 1~40자</p>
              </div>
              <div>
                <label className="mb-1 block text-xs text-subtle-foreground">설명 (선택)</label>
                <input type="text" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={200} className="w-full rounded-lg border border-control bg-modal px-3 py-2 text-sm text-foreground-strong" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button onClick={() => { setShowCreate(false); setEditTarget(null); }} className="rounded-lg px-4 py-2 text-sm text-muted-foreground hover:text-foreground-strong">취소</button>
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

      {memberTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center">
          <div className="absolute inset-0 bg-black/60" onClick={() => setMemberTarget(null)} />
          <div role="dialog" aria-modal="true" aria-label={`${memberTarget.name} 멤버 관리`} className="relative w-full max-w-2xl rounded-xl border border-hover bg-surface-panel p-6">
            <button onClick={() => setMemberTarget(null)} className="absolute right-4 top-4 text-subtle-foreground hover:text-hover-foreground">
              <X size={18} />
            </button>
            <h3 className="mb-1 text-lg font-semibold text-foreground-strong">{memberTarget.name} 멤버 관리</h3>
            <p className="mb-4 font-mono text-xs text-orange-400">@@{memberTarget.slug}</p>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <h4 className="mb-2 text-xs font-medium text-muted-foreground">현재 멤버 ({groupMembers.length})</h4>
                <div className="max-h-80 overflow-y-auto rounded-lg border border-hover bg-modal/40">
                  {groupMembers.length === 0 ? (
                    <p className="py-6 text-center text-xs text-faint-foreground">멤버 없음</p>
                  ) : (
                    groupMembers.map((m) => (
                      <div key={m.userId} className="flex items-center justify-between border-b border-hover/60 px-3 py-2 last:border-b-0">
                        <div className="min-w-0">
                          <div className="truncate text-sm text-foreground-strong">{m.name}</div>
                          <div className="truncate text-[10px] text-subtle-foreground">{m.email}</div>
                        </div>
                        <button onClick={() => handleRemoveMember(m.userId)} disabled={savingMembers} className="rounded p-1 text-subtle-foreground hover:bg-hover hover:text-red-400 disabled:opacity-40" title="제거">
                          <UserMinus size={13} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h4 className="text-xs font-medium text-muted-foreground">추가 ({candidates.length})</h4>
                </div>
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="이름·이메일 검색"
                  className="mb-2 w-full rounded-lg border border-control bg-modal px-3 py-1.5 text-xs text-foreground-strong"
                />
                <div className="max-h-72 overflow-y-auto rounded-lg border border-hover bg-modal/40">
                  {candidates.length === 0 ? (
                    <p className="py-6 text-center text-xs text-faint-foreground">없음</p>
                  ) : (
                    candidates.map((cm) => (
                      <div key={cm.userId} className="flex items-center justify-between border-b border-hover/60 px-3 py-2 last:border-b-0">
                        <div className="min-w-0">
                          <div className="truncate text-sm text-foreground-strong">{cm.name}</div>
                          <div className="truncate text-[10px] text-subtle-foreground">{cm.email} · {ROLE_LABELS[cm.role as ClassRole] ?? cm.role}</div>
                        </div>
                        <button
                          onClick={() => void handleAddMember(cm.userId)}
                          disabled={savingMembers}
                          className="rounded p-1 text-subtle-foreground hover:bg-hover hover:text-green-400 disabled:opacity-40"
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
    </div>
  );
}
