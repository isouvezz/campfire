'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { Search, UserMinus, Check, ChevronDown } from 'lucide-react';
import { getRoleLabel, getAssignableRoles, RoleSchema, type ClassRole } from '@campfire/shared';
import { getRoleIcon } from '@/lib/role-presentation';
import { useToast } from '@/components/ui/Toast';
import { PortalPopover } from '@/components/ui/PortalPopover';

interface Member {
  userId: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: string;
  joinedAt: string;
}

export function MembersTab({ classId, viewerRole }: { classId: string; viewerRole?: string }) {
  const { data: session } = useSession();
  const { toast } = useToast();
  const isAdmin = session?.user?.role === 'ADMIN';
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [actionPendingUserId, setActionPendingUserId] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const reload = useCallback(async (signal: AbortSignal) => {
    setLoading(true);
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/members?${params.toString()}`, { signal });
      if (signal.aborted) return;
      const json = await res.json();
      setMembers(json.data ?? []);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [classId, search]);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    debounceRef.current = setTimeout(() => { void reload(controller.signal); }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      controller.abort();
    };
  }, [reload]);

  const viewerRoleResolved =
    members.find((m) => m.userId === session?.user?.id)?.role ?? viewerRole;

  async function changeRole(userId: string, role: ClassRole) {
    const original = members.find((m) => m.userId === userId)?.role;
    // 낙관적 업데이트
    setMembers((list) => list.map((m) => (m.userId === userId ? { ...m, role } : m)));
    setActionPendingUserId(userId);
    const rollback = () => {
      if (original !== undefined) {
        setMembers((list) => list.map((m) => (m.userId === userId ? { ...m, role: original } : m)));
      }
    };
    try {
      const res = await fetch(`/api/v1/classes/${classId}/members/${userId}/role`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      });
      if (!res.ok) {
        rollback();
        const j = await res.json().catch(() => null);
        toast(j?.error?.message ?? '역할 변경 실패', 'error');
        return;
      }
      toast(`역할이 ${getRoleLabel(role)}(으)로 변경되었습니다`, 'success');
    } catch {
      rollback();
      toast('네트워크 오류로 역할 변경 실패', 'error');
    } finally {
      setActionPendingUserId(null);
    }
  }

  async function kick(userId: string, name: string) {
    if (!confirm(`${name}님을 클래스에서 제외하시겠습니까?\n메시지는 유지되지만 클래스 접근이 즉시 차단됩니다.`)) return;
    setActionPendingUserId(userId);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/members/${userId}`, { method: 'DELETE' });
      if (!res.ok && res.status !== 204) {
        const j = await res.json().catch(() => null);
        toast(j?.error?.message ?? '강퇴 실패', 'error');
        return;
      }
      toast(`${name}님이 제외되었습니다`, 'success');
      void reload(new AbortController().signal);
    } finally {
      setActionPendingUserId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
        <input
          type="text"
          value={search}
          placeholder="이름 또는 이메일로 검색"
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-lg bg-[#2c2e35] py-2.5 pl-9 pr-3 text-sm text-white placeholder-zinc-600 focus:outline-none focus:ring-1 focus:ring-orange-500"
        />
      </div>

      <ul className="divide-y divide-[#202225] overflow-hidden rounded-lg bg-[#2c2e35]">
        {loading && <li className="px-4 py-6 text-center text-sm text-zinc-500">로딩…</li>}

        {!loading && members.length === 0 && (
          <li className="px-4 py-8 text-center text-sm text-zinc-500">멤버가 없습니다</li>
        )}

        {members.map((m) => {
          const isSelf = m.userId === session?.user?.id;
          const assignable = getAssignableRoles({
            isAdmin,
            actorRole: viewerRoleResolved,
            targetRole: m.role,
            isSelf,
          });
          const canManage = assignable.length > 0;
          const pending = actionPendingUserId === m.userId;
          return (
            <li key={m.userId} className="flex items-center gap-3 px-4 py-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-700 text-sm font-semibold text-white">
                {m.name.charAt(0)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-zinc-100">{m.name}</div>
                <div className="truncate text-[11px] text-zinc-500">{m.email}</div>
              </div>
              <RoleSelect
                role={m.role}
                assignable={assignable}
                disabled={pending}
                onSelect={(next) => { if (next !== m.role) void changeRole(m.userId, next); }}
              />
              {canManage ? (
                <button
                  onClick={() => kick(m.userId, m.name)}
                  disabled={pending}
                  title="강퇴"
                  aria-label={`${m.name} 강퇴`}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-red-600/30 px-2 py-1 text-[11px] text-red-400 transition-colors hover:bg-red-600/10 disabled:opacity-50"
                >
                  <UserMinus size={11} />
                </button>
              ) : (
                <span className="shrink-0 text-[10px] text-zinc-600">{isSelf ? '본인' : ''}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const ROLE_BADGE_CLASS: Record<string, string> = {
  INSTRUCTOR: 'bg-orange-500/15 text-orange-300',
  ASSISTANT: 'bg-amber-500/15 text-amber-300',
  MANAGER: 'bg-sky-500/15 text-sky-300',
  MENTOR: 'bg-emerald-500/15 text-emerald-300',
  STUDENT: 'bg-zinc-700/60 text-zinc-300',
};

function RoleSelect({
  role,
  assignable,
  disabled,
  onSelect,
}: {
  role: string;
  assignable: ClassRole[];
  disabled: boolean;
  onSelect: (next: ClassRole) => void;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);
  const btnRef = useRef<HTMLButtonElement>(null);
  const badge = ROLE_BADGE_CLASS[role] ?? 'bg-zinc-700/60 text-zinc-300';
  const interactive = assignable.length > 0 && !disabled;

  // 드롭다운에 보여줄 역할: 부여 가능 역할 + 현재 역할(중복 제거, ClassRole 순서 유지)
  const order = RoleSchema.options;
  const items = order.filter((r) => assignable.includes(r) || r === role);

  if (!interactive) {
    return (
      <span className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium ${badge}`}>
        {getRoleIcon(role)}
        {getRoleLabel(role)}
      </span>
    );
  }

  return (
    <div className="relative shrink-0">
      <button
        ref={btnRef}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium transition-opacity hover:opacity-80 disabled:opacity-50 ${badge}`}
      >
        {getRoleIcon(role)}
        {getRoleLabel(role)}
        <ChevronDown size={11} />
      </button>
      <PortalPopover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={btnRef}
        align="right"
        panelClassName="w-40 rounded-lg border border-zinc-700 bg-zinc-800 py-1 shadow-xl"
      >
        <div role="menu">
          {items.map((r) => (
            <button
              key={r}
              role="menuitem"
              onClick={() => { setOpen(false); onSelect(r); }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-700"
            >
              {getRoleIcon(r)}
              <span className="flex-1">{getRoleLabel(r)}</span>
              {r === role && <Check size={12} className="text-zinc-400" />}
            </button>
          ))}
        </div>
      </PortalPopover>
    </div>
  );
}
