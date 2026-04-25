'use client';

import { useCallback, useEffect, useState } from 'react';
import { X, Shield, Crown, GraduationCap, MoreVertical } from 'lucide-react';
import { AvatarWithStatus } from '@/components/ui/AvatarWithStatus';
import { useToast } from '@/components/ui/Toast';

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

const ROLE_ORDER: Record<string, number> = { INSTRUCTOR: 0, TA: 1, STUDENT: 2 };
const ROLE_LABELS: Record<string, string> = { INSTRUCTOR: '강사', TA: '조교', STUDENT: '수강생' };
const ROLE_ICONS: Record<string, React.ReactNode> = {
  INSTRUCTOR: <Crown size={12} className="text-yellow-400" />,
  TA: <Shield size={12} className="text-purple-400" />,
  STUDENT: <GraduationCap size={12} className="text-zinc-500" />,
};

export function MemberPanel({ classId, isOpen, currentUserId, currentUserRole, getUserStatus, onClose, onMemberClick }: MemberPanelProps) {
  const [members, setMembers] = useState<Member[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [actionMenu, setActionMenu] = useState<{ userId: string; x: number; y: number } | null>(null);
  const { toast } = useToast();

  const canManage = currentUserRole === 'INSTRUCTOR' || currentUserRole === 'ADMIN';

  const loadMembers = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/members`);
      if (res.ok) {
        const json = await res.json() as { data: Member[] };
        setMembers(json.data);
      }
    } catch {
      // network error — 조용히 실패 (재시도 가능)
    }
    setIsLoading(false);
  }, [classId]);

  useEffect(() => {
    if (isOpen) loadMembers();
  }, [isOpen, loadMembers]);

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
    setActionMenu(null);
  }

  const [kickConfirm, setKickConfirm] = useState<string | null>(null);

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
    setActionMenu(null);
  }

  if (!isOpen) return null;

  // 역할별 그룹핑 + 온라인 우선 정렬
  const grouped = members.reduce<Record<string, Member[]>>((acc, m) => {
    const role = m.role || 'STUDENT';
    if (!acc[role]) acc[role] = [];
    acc[role].push(m);
    return acc;
  }, {});

  const sortedRoles = Object.keys(grouped).sort((a, b) => (ROLE_ORDER[a] ?? 9) - (ROLE_ORDER[b] ?? 9));

  return (
    <div className="flex h-full w-full flex-col border-l border-[#202225] bg-[#2c2e35] md:w-60">
      {/* 헤더 */}
      <div className="flex items-center justify-between border-b border-[#202225] bg-[#2c2e35]/50 px-3 py-2.5">
        <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">멤버 — {members.length}</span>
        <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-white md:hidden" aria-label="멤버 패널 닫기">
          <X size={14} />
        </button>
      </div>

      {/* 멤버 목록 */}
      <div className="flex-1 overflow-y-auto px-2 py-2">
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

        {sortedRoles.map((role) => {
          const roleMembers = grouped[role]!;
          const online = roleMembers.filter((m) => {
            const st = getUserStatus(m.userId);
            return st !== 'offline';
          });
          const offline = roleMembers.filter((m) => {
            const st = getUserStatus(m.userId);
            return st === 'offline';
          });

          return (
            <div key={role} className="mb-3">
              <div className="flex items-center gap-1 px-1 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                {ROLE_ICONS[role]}
                <span>{ROLE_LABELS[role] ?? role} — {roleMembers.length}</span>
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
                  onAction={(e) => setActionMenu({ userId: m.userId, x: e.clientX, y: e.clientY })}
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
                  onAction={(e) => setActionMenu({ userId: m.userId, x: e.clientX, y: e.clientY })}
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
          <div className="fixed inset-0 z-50" onClick={() => setActionMenu(null)} />
          <div
            className="fixed z-50 w-40 rounded-lg border border-zinc-700 bg-zinc-800 py-1 shadow-xl"
            style={{ left: Math.min(actionMenu.x, window.innerWidth - 180), top: Math.min(actionMenu.y, window.innerHeight - 200) }}
          >
            <div className="px-2 py-1 text-[10px] font-semibold text-zinc-500">역할 변경</div>
            {['INSTRUCTOR', 'TA', 'STUDENT'].map((role) => (
              <button
                key={role}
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
                onClick={() => setKickConfirm(actionMenu.userId)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-red-400 hover:bg-zinc-700"
              >
                퇴장시키기
              </button>
            )}
          </div>
        </>
      )}
    </div>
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
  onAction: (e: React.MouseEvent) => void;
}) {
  return (
    <div
      className={`group flex items-center gap-2 rounded px-1 py-1 hover:bg-zinc-800/60 cursor-pointer ${dimmed ? 'opacity-40' : ''}`}
      onClick={onClick}
    >
      <AvatarWithStatus userId={member.userId} name={member.name} avatarUrl={member.avatarUrl} status={status} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          <span className={`truncate text-[13px] ${dimmed ? 'text-zinc-600' : member.role === 'INSTRUCTOR' ? 'text-yellow-400' : member.role === 'TA' ? 'text-purple-400' : 'text-zinc-300'}`}>{member.name}</span>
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
          onClick={(e) => { e.stopPropagation(); onAction(e); }}
          className="hidden rounded p-0.5 text-zinc-600 hover:bg-zinc-700 hover:text-zinc-300 group-hover:block"
        >
          <MoreVertical size={12} />
        </button>
      )}
    </div>
  );
}
