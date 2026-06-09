'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownUp, Check, MoreVertical, Users as UsersIcon } from 'lucide-react';
import { ROLE_LABELS, ROLE_ORDER, isManagementRole, type ClassRole } from '@campfire/shared';
import { ROLE_ICONS } from '@/lib/role-presentation';
import { AvatarWithStatus } from '@/components/ui/AvatarWithStatus';
import { useToast } from '@/components/ui/Toast';
import { safeLocalStorage } from '@/lib/storage';
import { useBlockStore } from '../blockStore';
import { ReportModal } from './ReportModal';
import { RightSidebarShell } from './RightSidebarShell';
import {
  clampMenuPosition,
  getMemberRoleNameColorClass,
  groupMembersByRole,
  partitionMembersByOnline,
  sortRoleKeysByOrder,
  sortMembersBy,
  parseMemberSortMode,
  MEMBER_SORT_STORAGE_KEY,
  type MemberSortMode,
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
  // 비공개 채널 컨텍스트(있으면 채널 접근권 사람 목록으로 동작). 없으면 클래스 전체 명단(기존).
  channelId?: string;
  isPrivateChannel?: boolean;
  canManageChannel?: boolean;
  onManageClick?: () => void;
  refreshSignal?: unknown; // 값이 바뀌면 백그라운드 재로딩(예: 관리 모달 닫힘)
}

export function MemberPanel({ classId, isOpen, currentUserId, currentUserRole, getUserStatus, onClose, onMemberClick, channelId, isPrivateChannel, canManageChannel, onManageClick, refreshSignal }: MemberPanelProps) {
  const [members, setMembers] = useState<Member[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [fetchError, setFetchError] = useState(false);
  // 정렬 모드(이름순 기본 / 가입순) — 선택을 localStorage에 기억(온·오프라인 분할은 항상 유지).
  const [sortMode, setSortMode] = useState<MemberSortMode>(() => parseMemberSortMode(safeLocalStorage.getItem(MEMBER_SORT_STORAGE_KEY)));
  const changeSortMode = useCallback((m: MemberSortMode) => {
    setSortMode(m);
    safeLocalStorage.setItem(MEMBER_SORT_STORAGE_KEY, m);
  }, []);
  const [actionMenu, setActionMenu] = useState<{ userId: string; x: number; y: number } | null>(null);
  const [reportUserId, setReportUserId] = useState<string | null>(null);
  const actionTriggerRef = useRef<HTMLButtonElement | null>(null);
  const { toast } = useToast();

  // 이미 한 번 fetch한 sourceKey(채널/클래스)를 기억해 재오픈 시 스켈레톤을 건너뜀 (stale-while-revalidate)
  const fetchedClassIdRef = useRef<string | null>(null);

  const canManage = isManagementRole(currentUserRole) || currentUserRole === 'ADMIN';
  const blockedUserIds = useBlockStore((s) => s.blockedUserIds);

  // 비공개 채널 모드: 채널 접근권 사람 목록을 렌더. 행 관리액션(역할변경·추방)은 클래스 작업이라 숨김.
  const channelMode = Boolean(isPrivateChannel && channelId);
  const canManageRows = canManage && !channelMode;
  const sourceKey = channelMode ? `ch:${channelId}` : `cls:${classId}`;

  const loadMembers = useCallback(async (background = false) => {
    if (!background) setIsLoading(true);
    try {
      const url = channelMode
        ? `/api/v1/channels/${channelId}/access`
        : `/api/v1/classes/${classId}/members`;
      const res = await fetch(url);
      if (res.ok) {
        const json = await res.json() as { data: Member[] | { people: Member[] } };
        const list = Array.isArray(json.data) ? json.data : json.data.people;
        setMembers(list);
        setFetchError(false);
        fetchedClassIdRef.current = sourceKey;
      } else {
        setFetchError(true);
      }
    } catch {
      setFetchError(true);
    }
    if (!background) setIsLoading(false);
  }, [channelMode, channelId, classId, sourceKey]);

  function closeActionMenu() {
    setActionMenu(null);
    setKickConfirm(null);
    actionTriggerRef.current?.focus();
    actionTriggerRef.current = null;
  }

  useEffect(() => {
    if (!isOpen) return;
    if (fetchedClassIdRef.current !== sourceKey) {
      fetchedClassIdRef.current = null;
      loadMembers(false);
    } else {
      loadMembers(true);
    }
  }, [isOpen, sourceKey, refreshSignal, loadMembers]);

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

  // 차단/해제 — 낙관적 갱신 + 실패 롤백. 본인 제외(메뉴 트리거에서 isSelf 가드).
  async function handleToggleBlock(userId: string) {
    const store = useBlockStore.getState();
    const wasBlocked = store.blockedUserIds.includes(userId);
    if (wasBlocked) store.removeBlock(userId);
    else store.addBlock(userId);
    try {
      const res = wasBlocked
        ? await fetch(`/api/v1/blocks/${userId}`, { method: 'DELETE' })
        : await fetch('/api/v1/blocks', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ blockedId: userId }),
          });
      if (res.ok) {
        toast(wasBlocked ? '차단을 해제했습니다' : '사용자를 차단했습니다', 'success');
      } else {
        if (wasBlocked) store.addBlock(userId);
        else store.removeBlock(userId);
        toast(wasBlocked ? '차단 해제에 실패했습니다' : '차단에 실패했습니다', 'error');
      }
    } catch {
      if (wasBlocked) store.addBlock(userId);
      else store.removeBlock(userId);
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
      headerActions={<MemberSortMenu value={sortMode} onChange={changeSortMode} />}
    >
      <div className="px-2 py-2">
        <div className="px-1 pb-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="멤버 검색…"
            aria-label="멤버 검색"
            className="w-full rounded bg-hover px-2 py-1.5 text-xs text-foreground-strong placeholder-subtle-foreground focus:outline-none focus:ring-1 focus:ring-orange-500"
          />
        </div>
        {channelMode && canManageChannel && onManageClick && (
          <button
            type="button"
            onClick={onManageClick}
            className="mx-3 mb-2 flex items-center justify-center gap-1.5 rounded-md border border-control bg-hover px-3 py-1.5 text-xs font-medium text-foreground-bright hover:bg-control transition-colors"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>
            멤버 초대 · 관리
          </button>
        )}
        {!isLoading && q && sortedRoles.length === 0 && (
          <p className="px-2 py-4 text-center text-xs text-subtle-foreground">검색 결과 없음</p>
        )}
        {isLoading && (
          <div className="space-y-3 px-1">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="flex items-center gap-2">
                <div className="h-8 w-8 animate-pulse rounded-full bg-hover" />
                <div className="h-3 w-20 animate-pulse rounded bg-hover" />
              </div>
            ))}
          </div>
        )}

        {!isLoading && fetchError && members.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-2 py-6 text-center">
            <p className="text-xs text-muted-foreground">멤버 목록을 불러오지 못했습니다.</p>
            <button
              type="button"
              onClick={() => loadMembers(false)}
              className="rounded bg-control px-3 py-1 text-xs text-hover-foreground hover:bg-control-strong"
            >
              다시 시도
            </button>
          </div>
        )}

        {sortedRoles.map((role) => {
          const roleMembers = grouped[role]!;
          const part = partitionMembersByOnline(roleMembers, getUserStatus);
          // 온·오프라인 분할은 항상 유지하고, 각 묶음에 선택한 정렬(가입순/이름순) 적용.
          const online = sortMembersBy(part.online, sortMode);
          const offline = sortMembersBy(part.offline, sortMode);

          return (
            <div key={role} className="mb-3">
              <div className="flex items-center gap-1 px-1 py-1 text-[10px] font-semibold uppercase tracking-wider text-subtle-foreground">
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
                  onClick={(e) => onMemberClick(m.userId, m.name, m.role, m.avatarUrl ?? null, e)}
                  onAction={(e, btn) => { actionTriggerRef.current = btn; setActionMenu({ userId: m.userId, x: e.clientX, y: e.clientY }); }}
                  dimmed
                />
              ))}
            </div>
          );
        })}
      </div>

      {/* 액션 메뉴 (역할 변경 / 퇴장 / 차단 / 신고) — 역할변경·퇴장은 관리자만, 차단·신고는 모든 사용자(본인 제외) */}
      {actionMenu && (
        <>
          <div
            className="fixed inset-0 z-50"
            onClick={closeActionMenu}
            onKeyDown={(e) => { if (e.key === 'Escape') closeActionMenu(); }}
          />
          <div
            role="menu"
            aria-label="멤버 관리"
            className="fixed z-50 w-40 rounded-lg border border-control bg-hover py-1 shadow-xl"
            style={clampMenuPosition({
              x: actionMenu.x,
              y: actionMenu.y,
              viewportWidth: window.innerWidth,
              viewportHeight: window.innerHeight,
            })}
            onKeyDown={(e) => { if (e.key === 'Escape') closeActionMenu(); }}
          >
            {canManageRows && (
              <>
                <div className="px-2 py-1 text-[10px] font-semibold text-subtle-foreground">역할 변경</div>
                {(['INSTRUCTOR', 'ASSISTANT', 'MANAGER', 'MENTOR', 'STUDENT'] as const).map((role) => (
                  <button
                    key={role}
                    role="menuitem"
                    onClick={() => handleChangeRole(actionMenu.userId, role)}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-hover-foreground hover:bg-control"
                  >
                    {ROLE_ICONS[role]}
                    <span>{ROLE_LABELS[role]}</span>
                  </button>
                ))}
                <div className="my-1 border-t border-control" />
                {kickConfirm === actionMenu.userId ? (
                  <div className="px-3 py-1.5">
                    <p className="text-[10px] text-red-600 dark:text-red-400 mb-1">정말 퇴장시키겠습니까?</p>
                    <div className="flex gap-1">
                      <button onClick={() => { handleKick(actionMenu.userId); setKickConfirm(null); }} className="rounded bg-red-600 px-2 py-0.5 text-[10px] text-white hover:bg-red-500">확인</button>
                      <button onClick={() => setKickConfirm(null)} className="rounded bg-control px-2 py-0.5 text-[10px] text-hover-foreground hover:bg-control-strong">취소</button>
                    </div>
                  </div>
                ) : (
                  <button
                    role="menuitem"
                    onClick={() => setKickConfirm(actionMenu.userId)}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-red-600 dark:text-red-400 hover:bg-control"
                  >
                    퇴장시키기
                  </button>
                )}
                <div className="my-1 border-t border-control" />
              </>
            )}
            <button
              role="menuitem"
              onClick={() => handleToggleBlock(actionMenu.userId)}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-hover-foreground hover:bg-control"
            >
              {blockedUserIds.includes(actionMenu.userId) ? '차단 해제' : '차단'}
            </button>
            <button
              role="menuitem"
              onClick={() => { setReportUserId(actionMenu.userId); closeActionMenu(); }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-hover-foreground hover:bg-control"
            >
              신고
            </button>
          </div>
        </>
      )}

      {reportUserId && (
        <ReportModal
          open
          onClose={() => setReportUserId(null)}
          targetType="USER"
          targetUserId={reportUserId}
          classId={classId}
        />
      )}
    </RightSidebarShell>
  );
}

/** 멤버 정렬 드롭다운 — 헤더 X 버튼 옆(headerActions). 가입순/이름순 선택(온·오프라인 분할은 항상). */
function MemberSortMenu({ value, onChange }: { value: MemberSortMode; onChange: (m: MemberSortMode) => void }) {
  const [open, setOpen] = useState(false);
  const options: { mode: MemberSortMode; label: string }[] = [
    { mode: 'enrolled', label: '가입순' },
    { mode: 'name', label: '이름순' },
  ];
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="rounded p-1 text-muted-foreground transition-colors hover:bg-hover hover:text-foreground-strong"
        title="정렬"
        aria-label="멤버 정렬"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <ArrowDownUp size={14} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden="true" />
          <div role="menu" className="absolute right-0 z-50 mt-1 w-28 rounded-md border border-control bg-popover py-1 shadow-xl">
            {options.map((o) => (
              <button
                key={o.mode}
                type="button"
                role="menuitemradio"
                aria-checked={value === o.mode}
                onClick={() => { onChange(o.mode); setOpen(false); }}
                className={`flex w-full items-center gap-1.5 px-2.5 py-1.5 text-xs transition-colors hover:bg-hover ${value === o.mode ? 'font-medium text-orange-500' : 'text-foreground-strong'}`}
              >
                {value === o.mode ? <Check size={12} /> : <span className="w-3" />}
                {o.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function MemberItem({
  member, status, isSelf, dimmed, onClick, onAction,
}: {
  member: Member;
  status: string;
  isSelf: boolean;
  dimmed?: boolean;
  onClick: (e: React.MouseEvent) => void;
  onAction: (e: React.MouseEvent, btn: HTMLButtonElement) => void;
}) {
  return (
    <button
      type="button"
      className={`group flex w-full items-center gap-2 rounded px-1 py-1 text-left hover:bg-hover/60 ${dimmed ? 'opacity-40' : ''}`}
      onClick={onClick}
    >
      <AvatarWithStatus userId={member.userId} name={member.name} avatarUrl={member.avatarUrl} status={status} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          <span className={`truncate text-[13px] ${getMemberRoleNameColorClass(member.role, { dimmed })}`}>{member.name}</span>
          {isSelf && <span className="text-[9px] text-faint-foreground">(나)</span>}
        </div>
        {member.statusMessage && !dimmed && (
          <div className="truncate text-[10px] text-faint-foreground">
            {member.statusEmoji && <span className="mr-0.5">{member.statusEmoji}</span>}
            {member.statusMessage}
          </div>
        )}
      </div>
      {!isSelf && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onAction(e, e.currentTarget); }}
          className="hidden rounded p-1.5 text-muted-foreground hover:bg-control hover:text-foreground-strong group-hover:block [@media(hover:none)]:!block md:p-0.5"
        >
          <MoreVertical size={16} className="md:h-3 md:w-3" />
        </button>
      )}
    </button>
  );
}
