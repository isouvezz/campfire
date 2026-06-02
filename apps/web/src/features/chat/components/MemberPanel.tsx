'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MoreVertical, Users as UsersIcon } from 'lucide-react';
import { ROLE_LABELS, ROLE_ORDER, isManagementRole, type ClassRole } from '@campfire/shared';
import { ROLE_ICONS } from '@/lib/role-presentation';
import { AvatarWithStatus } from '@/components/ui/AvatarWithStatus';
import { useToast } from '@/components/ui/Toast';
import { RightSidebarShell } from './RightSidebarShell';
import {
  clampMenuPosition,
  getMemberRoleNameColorClass,
  groupMembersByRole,
  partitionMembersByOnline,
  sortRoleKeysByOrder,
} from './_lib';

interface Member {
  userId: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  role: string;
  status: string;
  statusMessage: string | null;
  statusEmoji: string | null;
}

interface MemberPanelProps {
  classId: string;
  isOpen: boolean;
  currentUserId: string;
  currentUserRole: string;
  getUserStatus: (userId: string) => string;
  onClose: () => void;
  onMemberClick: (userId: string, userName: string, userRole: string, avatarUrl: string | null, e: React.MouseEvent) => void;
}

export function MemberPanel({ classId, isOpen, currentUserId, currentUserRole, getUserStatus, onClose, onMemberClick }: MemberPanelProps) {
  const [members, setMembers] = useState<Member[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [fetchError, setFetchError] = useState(false);
  const [actionMenu, setActionMenu] = useState<{ userId: string; x: number; y: number } | null>(null);
  const actionTriggerRef = useRef<HTMLButtonElement | null>(null);
  const { toast } = useToast();

  // 이미 한 번 fetch한 classId를 기억해 재오픈 시 스켈레톤을 건너뜀 (stale-while-revalidate)
  const fetchedClassIdRef = useRef<string | null>(null);

  const canManage = isManagementRole(currentUserRole) || currentUserRole === 'ADMIN';

  const loadMembers = useCallback(async (background = false) => {
    if (!background) setIsLoading(true);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/members`);
      if (res.ok) {
        const json = await res.json() as { data: Member[] };
        setMembers(json.data);
        setFetchError(false);
        fetchedClassIdRef.current = classId;
      } else {
        setFetchError(true);
      }
    } catch {
      setFetchError(true);
    }
    if (!background) setIsLoading(false);
  }, [classId]);

  function closeActionMenu() {
    setActionMenu(null);
    setKickConfirm(null);
    actionTriggerRef.current?.focus();
    actionTriggerRef.current = null;
  }

  useEffect(() => {
    if (!isOpen) return;
    // classId가 바뀌면 캐시 무효화 → 스켈레톤 표시
    if (fetchedClassIdRef.current !== classId) {
      fetchedClassIdRef.current = null;
      loadMembers(false);
    } else {
      // 같은 classId → 캐시된 데이터를 즉시 보여주면서 백그라운드 갱신
      loadMembers(true);
    }
  }, [isOpen, classId, loadMembers]);

  async function handleChangeRole(userId: string, newRole: string) {
    try {
      const res = await fetch(`/api/v1/classes/${classId}/members`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, role: newRole }),
      });
      if (res.ok) {
        setMembers((prev) => prev.map((m) => m.userId === userId ? { ...m, role: newRole } : m));
        toast('역할이 변경되었습니다', 'success');
      } else {
        toast('역할 변경에 실패했습니다', 'error');
      }
    } catch {
      toast('네트워크 오류가 발생했습니다', 'error');
    }
    closeActionMenu();
  }

  const [kickConfirm, setKickConfirm] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  async function handleKick(userId: string) {
    try {
      const res = await fetch(`/api/v1/classes/${classId}/members`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      });
      if (res.ok) {
        setMembers((prev) => prev.filter((m) => m.userId !== userId));
        toast('멤버가 퇴장되었습니다', 'success');
      } else {
        toast('퇴장 처리에 실패했습니다', 'error');
      }
    } catch {
      toast('네트워크 오류가 발생했습니다', 'error');
    }
    closeActionMenu();
  }

  if (!isOpen) return null;

  // 역할별 그룹핑 + 온라인 우선 정렬
  const q = query.trim().toLowerCase();
  const visibleMembers = q ? members.filter((m) => m.name.toLowerCase().includes(q)) : members;
  const grouped = groupMembersByRole(visibleMembers);
  const sortedRoles = sortRoleKeysByOrder(Object.keys(grouped), ROLE_ORDER);

  return (
    <RightSidebarShell
      icon={<UsersIcon size={14} />}
      title="멤버"
      count={members.length}
      onClose={onClose}
      closeLabel="멤버 패널 닫기"
      widthClassName="md:w-64"
    >
      <div className="px-2 py-2">
        <div className="px-1 pb-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="멤버 검색…"
            aria-label="멤버 검색"
            className="w-full rounded bg-zinc-800 px-2 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:ring-1 focus:ring-orange-500"
          />
        </div>
        {!isLoading && q && sortedRoles.length === 0 && (
          <p className="px-2 py-4 text-center text-xs text-zinc-500">검색 결과 없음</p>
        )}
        {isLoading && (
          <div className="space-y-3 px-1">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="flex items-center gap-2">
                <div className="h-8 w-8 animate-pulse rounded-full bg-zinc-800" />
                <div className="h-3 w-20 animate-pulse rounded bg-zinc-800" />
              </div>
            ))}
          </div>
        )}

        {!isLoading && fetchError && members.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-2 py-6 text-center">
            <p className="text-xs text-zinc-400">멤버 목록을 불러오지 못했습니다.</p>
            <button
              type="button"
              onClick={() => loadMembers(false)}
              className="rounded bg-zinc-700 px-3 py-1 text-xs text-zinc-300 hover:bg-zinc-600"
            >
              다시 시도
            </button>
          </div>
        )}

        {sortedRoles.map((role) => {
          const roleMembers = grouped[role]!;
          const { online, offline } = partitionMembersByOnline(roleMembers, getUserStatus);

          return (
            <div key={role} className="mb-3">
              <div className="flex items-center gap-1 px-1 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                {ROLE_ICONS[role as ClassRole]}
                <span>{ROLE_LABELS[role as ClassRole] ?? role} — {roleMembers.length}</span>
              </div>

              {/* 온라인 멤버 */}
              {online.map((m) => (
                <MemberItem
                  key={m.userId}
                  member={m}
                  status={getUserStatus(m.userId)}
                  isSelf={m.userId === currentUserId}
                  canManage={canManage}
                  onClick={(e) => onMemberClick(m.userId, m.name, m.role, m.avatarUrl ?? null, e)}
                  onAction={(e, btn) => { actionTriggerRef.current = btn; setActionMenu({ userId: m.userId, x: e.clientX, y: e.clientY }); }}
                />
              ))}

              {/* 오프라인 멤버 */}
              {offline.map((m) => (
                <MemberItem
                  key={m.userId}
                  member={m}
                  status="offline"
                  isSelf={m.userId === currentUserId}
                  canManage={canManage}
                  onClick={(e) => onMemberClick(m.userId, m.name, m.role, m.avatarUrl ?? null, e)}
                  onAction={(e, btn) => { actionTriggerRef.current = btn; setActionMenu({ userId: m.userId, x: e.clientX, y: e.clientY }); }}
                  dimmed
                />
              ))}
            </div>
          );
        })}
      </div>

      {/* 액션 메뉴 (역할 변경 / 퇴장) */}
      {actionMenu && canManage && (
        <>
          <div
            className="fixed inset-0 z-50"
            onClick={closeActionMenu}
            onKeyDown={(e) => { if (e.key === 'Escape') closeActionMenu(); }}
          />
          <div
            role="menu"
            aria-label="멤버 관리"
            className="fixed z-50 w-40 rounded-lg border border-zinc-700 bg-zinc-800 py-1 shadow-xl"
            style={clampMenuPosition({
              x: actionMenu.x,
              y: actionMenu.y,
              viewportWidth: window.innerWidth,
              viewportHeight: window.innerHeight,
            })}
            onKeyDown={(e) => { if (e.key === 'Escape') closeActionMenu(); }}
          >
            <div className="px-2 py-1 text-[10px] font-semibold text-zinc-500">역할 변경</div>
            {(['INSTRUCTOR', 'ASSISTANT', 'MANAGER', 'MENTOR', 'STUDENT'] as const).map((role) => (
              <button
                key={role}
                role="menuitem"
                onClick={() => handleChangeRole(actionMenu.userId, role)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-700"
              >
                {ROLE_ICONS[role]}
                <span>{ROLE_LABELS[role]}</span>
              </button>
            ))}
            <div className="my-1 border-t border-zinc-700" />
            {kickConfirm === actionMenu.userId ? (
              <div className="px-3 py-1.5">
                <p className="text-[10px] text-red-400 mb-1">정말 퇴장시키겠습니까?</p>
                <div className="flex gap-1">
                  <button onClick={() => { handleKick(actionMenu.userId); setKickConfirm(null); }} className="rounded bg-red-600 px-2 py-0.5 text-[10px] text-white hover:bg-red-500">확인</button>
                  <button onClick={() => setKickConfirm(null)} className="rounded bg-zinc-700 px-2 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-600">취소</button>
                </div>
              </div>
            ) : (
              <button
                role="menuitem"
                onClick={() => setKickConfirm(actionMenu.userId)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-red-400 hover:bg-zinc-700"
              >
                퇴장시키기
              </button>
            )}
          </div>
        </>
      )}
    </RightSidebarShell>
  );
}

function MemberItem({
  member, status, isSelf, canManage, dimmed, onClick, onAction,
}: {
  member: Member;
  status: string;
  isSelf: boolean;
  canManage: boolean;
  dimmed?: boolean;
  onClick: (e: React.MouseEvent) => void;
  onAction: (e: React.MouseEvent, btn: HTMLButtonElement) => void;
}) {
  return (
    <button
      type="button"
      className={`group flex w-full items-center gap-2 rounded px-1 py-1 text-left hover:bg-zinc-800/60 ${dimmed ? 'opacity-40' : ''}`}
      onClick={onClick}
    >
      <AvatarWithStatus userId={member.userId} name={member.name} avatarUrl={member.avatarUrl} status={status} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          <span className={`truncate text-[13px] ${getMemberRoleNameColorClass(member.role, { dimmed })}`}>{member.name}</span>
          {isSelf && <span className="text-[9px] text-zinc-600">(나)</span>}
        </div>
        {member.statusMessage && !dimmed && (
          <div className="truncate text-[10px] text-zinc-600">
            {member.statusEmoji && <span className="mr-0.5">{member.statusEmoji}</span>}
            {member.statusMessage}
          </div>
        )}
      </div>
      {canManage && !isSelf && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onAction(e, e.currentTarget); }}
          className="hidden rounded p-0.5 text-zinc-600 hover:bg-zinc-700 hover:text-zinc-300 group-hover:block [@media(hover:none)]:!block"
        >
          <MoreVertical size={12} />
        </button>
      )}
    </button>
  );
}
