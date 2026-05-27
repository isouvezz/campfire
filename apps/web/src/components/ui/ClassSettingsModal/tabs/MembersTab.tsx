'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { Search, ArrowRight, UserMinus } from 'lucide-react';
import { getRoleLabel } from '@campfire/shared';
import { canManageMember } from '../_lib';
import { useToast } from '@/components/ui/Toast';

interface Member {
  userId: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: string;
  joinedAt: string;
}

const ROLE_BADGE_CLASS: Record<string, string> = {
  INSTRUCTOR: 'bg-orange-500/15 text-orange-300',
  ASSISTANT: 'bg-amber-500/15 text-amber-300',
  MANAGER: 'bg-sky-500/15 text-sky-300',
  MENTOR: 'bg-emerald-500/15 text-emerald-300',
  STUDENT: 'bg-zinc-700/60 text-zinc-300',
};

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

  async function changeRole(userId: string, role: 'STUDENT' | 'MENTOR') {
    setActionPendingUserId(userId);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/members/${userId}/role`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        toast(j?.error?.message ?? '역할 변경 실패', 'error');
        return;
      }
      toast(`역할이 ${getRoleLabel(role)}(으)로 변경되었습니다`, 'success');
      void reload(new AbortController().signal);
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
          const canManage = !isSelf && canManageMember(viewerRole, m.role, isAdmin);
          const pending = actionPendingUserId === m.userId;
          const roleBadge = ROLE_BADGE_CLASS[m.role] ?? 'bg-zinc-700/60 text-zinc-300';
          return (
            <li key={m.userId} className="flex items-center gap-3 px-4 py-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-700 text-sm font-semibold text-white">
                {m.name.charAt(0)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-zinc-100">{m.name}</div>
                <div className="truncate text-[11px] text-zinc-500">{m.email}</div>
              </div>
              <span className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-medium ${roleBadge}`}>
                {getRoleLabel(m.role)}
              </span>
              {canManage ? (
                <div className="flex shrink-0 gap-1">
                  {m.role === 'STUDENT' && (
                    <button
                      onClick={() => changeRole(m.userId, 'MENTOR')}
                      disabled={pending}
                      className="inline-flex items-center gap-1 rounded-md bg-zinc-700/70 px-2 py-1 text-[11px] text-zinc-100 transition-colors hover:bg-zinc-600 disabled:opacity-50"
                    >
                      <ArrowRight size={11} />
                      <span>멘토</span>
                    </button>
                  )}
                  {m.role === 'MENTOR' && (
                    <button
                      onClick={() => changeRole(m.userId, 'STUDENT')}
                      disabled={pending}
                      className="inline-flex items-center gap-1 rounded-md bg-zinc-700/70 px-2 py-1 text-[11px] text-zinc-100 transition-colors hover:bg-zinc-600 disabled:opacity-50"
                    >
                      <ArrowRight size={11} />
                      <span>학생</span>
                    </button>
                  )}
                  <button
                    onClick={() => kick(m.userId, m.name)}
                    disabled={pending}
                    title="강퇴"
                    aria-label={`${m.name} 강퇴`}
                    className="inline-flex items-center gap-1 rounded-md border border-red-600/30 px-2 py-1 text-[11px] text-red-400 transition-colors hover:bg-red-600/10 disabled:opacity-50"
                  >
                    <UserMinus size={11} />
                  </button>
                </div>
              ) : (
                <span className="shrink-0 text-[10px] text-zinc-600">
                  {isSelf ? '본인' : '어드민에서 관리'}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
