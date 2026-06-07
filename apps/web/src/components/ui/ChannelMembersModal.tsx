'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';

interface ClassUser {
  id: string;
  name: string;
  avatarUrl?: string | null;
  emailPrefix?: string;
  role: string;
}
interface ClassGroup {
  id: string;
  name: string;
  slug: string;
  memberCount: number;
}

interface ChannelMembersModalProps {
  isOpen: boolean;
  channelId: string;
  classId: string;
  canEdit: boolean; // INSTRUCTOR/ASSISTANT/MANAGER/ADMIN에서만 true
  onClose: () => void;
}

export function ChannelMembersModal({ isOpen, channelId, classId, canEdit, onClose }: ChannelMembersModalProps) {
  // 현재 채널의 멤버·그룹 (read-only 표시 기준)
  const [currentMemberIds, setCurrentMemberIds] = useState<Set<string>>(new Set());
  const [currentGroupIds, setCurrentGroupIds] = useState<Set<string>>(new Set());
  const [allowManagerBypass, setAllowManagerBypass] = useState(true);

  // 클래스 전체 사용자·그룹 (체크박스 후보)
  const [users, setUsers] = useState<ClassUser[]>([]);
  const [groups, setGroups] = useState<ClassGroup[]>([]);

  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(false);
  // 진행 중 mutation — 같은 항목 빠른 중복 클릭 방지 + 사용자에게 spinner 의도 표시
  const [pendingUserIds, setPendingUserIds] = useState<Set<string>>(new Set());
  const [pendingGroupIds, setPendingGroupIds] = useState<Set<string>>(new Set());
  const { toast } = useToast();

  useEscClose(onClose);
  const focusTrapRef = useFocusTrap<HTMLDivElement>();

  // 초기 로드: 현재 멤버·그룹 + 클래스 전체 사용자·그룹 병렬 fetch
  useEffect(() => {
    if (!isOpen || !channelId || !classId) return;
    // re-open 시 이전 채널의 stale state 잠깐 보이는 플리커 방지
    setCurrentMemberIds(new Set());
    setCurrentGroupIds(new Set());
    setUsers([]);
    setGroups([]);
    setFilter('');
    const controller = new AbortController();
    setLoading(true);
    async function load() {
      try {
        const [accessRes, usersRes, groupsRes] = await Promise.all([
          fetch(`/api/v1/channels/${channelId}/access`, { signal: controller.signal }),
          fetch(`/api/v1/users/search?q=&classId=${classId}`, { signal: controller.signal }),
          fetch(`/api/v1/classes/${classId}/groups/suggestions?q=`, { signal: controller.signal }),
        ]);
        if (accessRes.ok) {
          const j = await accessRes.json() as {
            data: { members: { id: string }[]; groups: { id: string }[]; allowManagerBypass: boolean };
          };
          setCurrentMemberIds(new Set(j.data.members.map((m) => m.id)));
          setCurrentGroupIds(new Set(j.data.groups.map((g) => g.id)));
          setAllowManagerBypass(j.data.allowManagerBypass);
        }
        if (usersRes.ok) {
          const j = await usersRes.json() as { data: ClassUser[] };
          setUsers(j.data);
        }
        if (groupsRes.ok) {
          const j = await groupsRes.json() as { data: ClassGroup[] };
          setGroups(j.data);
        }
      } catch { /* aborted */ }
      finally { setLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [isOpen, channelId, classId]);

  async function toggleBypass(next: boolean) {
    // 낙관적 업데이트
    const prev = allowManagerBypass;
    setAllowManagerBypass(next);
    try {
      const res = await fetch(`/api/v1/channels/${channelId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allowManagerBypass: next }),
      });
      if (res.ok) {
        // bypass 변경 시 사이드바·헤더의 canAccessContent 즉시 갱신 — socket loopback 없는 본인 클라이언트 보완.
        window.dispatchEvent(new Event('campfire:channels:refetch'));
        if (!next) {
          toast('이제 일반 관리자도 이 채널 메시지를 볼 수 없습니다', 'info');
        }
      } else {
        setAllowManagerBypass(prev);
        toast('관리자 자동 접근 토글 변경 실패', 'error');
      }
    } catch {
      setAllowManagerBypass(prev);
      toast('네트워크 오류 — 잠시 후 다시 시도', 'error');
    }
  }

  async function toggleUserMembership(userId: string) {
    if (pendingUserIds.has(userId)) return;
    const isMember = currentMemberIds.has(userId);
    // 낙관적 업데이트 + inFlight 표시
    setPendingUserIds((p) => { const n = new Set(p); n.add(userId); return n; });
    setCurrentMemberIds((prev) => {
      const n = new Set(prev);
      if (isMember) n.delete(userId); else n.add(userId);
      return n;
    });
    try {
      const res = await fetch(`/api/v1/channels/${channelId}/members`, {
        method: isMember ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      });
      if (!res.ok) {
        // rollback
        setCurrentMemberIds((prev) => {
          const n = new Set(prev);
          if (isMember) n.add(userId); else n.delete(userId);
          return n;
        });
        toast(isMember ? '멤버 제거 실패' : '멤버 추가 실패', 'error');
      }
    } catch {
      setCurrentMemberIds((prev) => {
        const n = new Set(prev);
        if (isMember) n.add(userId); else n.delete(userId);
        return n;
      });
      toast('네트워크 오류', 'error');
    } finally {
      setPendingUserIds((p) => { const n = new Set(p); n.delete(userId); return n; });
    }
  }

  async function toggleGroupMembership(groupId: string) {
    if (pendingGroupIds.has(groupId)) return;
    const isMember = currentGroupIds.has(groupId);
    setPendingGroupIds((p) => { const n = new Set(p); n.add(groupId); return n; });
    setCurrentGroupIds((prev) => {
      const n = new Set(prev);
      if (isMember) n.delete(groupId); else n.add(groupId);
      return n;
    });
    try {
      const res = isMember
        ? await fetch(`/api/v1/channels/${channelId}/groups/${groupId}`, { method: 'DELETE' })
        : await fetch(`/api/v1/channels/${channelId}/groups`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ groupIds: [groupId] }),
          });
      if (!res.ok) {
        setCurrentGroupIds((prev) => {
          const n = new Set(prev);
          if (isMember) n.add(groupId); else n.delete(groupId);
          return n;
        });
        toast(isMember ? '그룹 제거 실패' : '그룹 추가 실패', 'error');
      }
    } catch {
      setCurrentGroupIds((prev) => {
        const n = new Set(prev);
        if (isMember) n.add(groupId); else n.delete(groupId);
        return n;
      });
      toast('네트워크 오류', 'error');
    } finally {
      setPendingGroupIds((p) => { const n = new Set(p); n.delete(groupId); return n; });
    }
  }

  const filteredUsers = filter.trim()
    ? users.filter((u) => u.name.toLowerCase().includes(filter.trim().toLowerCase()))
    : users;
  const filteredGroups = filter.trim()
    ? groups.filter((g) =>
        g.name.toLowerCase().includes(filter.trim().toLowerCase()) ||
        g.slug.toLowerCase().includes(filter.trim().toLowerCase()),
      )
    : groups;

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/60 animate-fade-in" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div ref={focusTrapRef} role="dialog" aria-modal="true" aria-label="채널 멤버 관리" className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl bg-surface shadow-2xl" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between border-b border-border-strong px-5 py-4">
            <h2 className="text-base font-semibold text-foreground-strong">
              {canEdit ? '채널 멤버 관리' : '채널 멤버'}
            </h2>
            <button onClick={onClose} className="rounded-lg p-1.5 text-muted-foreground hover:bg-control hover:text-foreground-strong" aria-label="닫기">
              <X size={18} />
            </button>
          </div>

          <div className="px-5 py-4 space-y-4">
            {/* 자동 우회 토글 */}
            <div className="rounded-lg bg-surface-panel px-3 py-2.5">
              <div className="flex items-start justify-between">
                <div className="flex-1 pr-3">
                  <div className="text-sm text-foreground-bright">관리자 자동 접근 허용</div>
                  <div className="mt-0.5 text-[11px] text-subtle-foreground">
                    강사·조교·매니저가 멤버 추가 없이 이 채널을 볼 수 있습니다
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => canEdit && void toggleBypass(!allowManagerBypass)}
                  disabled={!canEdit}
                  className={`relative mt-1 inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                    allowManagerBypass ? 'bg-orange-500' : 'bg-control-strong'
                  } ${!canEdit ? 'opacity-50 cursor-not-allowed' : ''}`}
                  aria-label="관리자 자동 접근 허용"
                >
                  <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
                    allowManagerBypass ? 'translate-x-5' : 'translate-x-1'
                  }`} />
                </button>
              </div>
              {!allowManagerBypass && (
                <div className="mt-2 rounded border border-orange-200 bg-orange-50 px-2 py-1.5 text-[11px] text-orange-800 dark:border-orange-700/30 dark:bg-orange-900/20 dark:text-orange-300">
                  이 채널의 메시지는 다른 관리자도 볼 수 없습니다. 다만 채널 자체는 다른 관리자가 삭제·통제하거나 자동 접근을 다시 켤 수 있습니다.
                </div>
              )}
            </div>

            {/* 멤버·그룹 리스트 */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  접근 가능한 사용자·그룹
                </label>
                <div className="text-[11px] text-subtle-foreground">
                  현재 {currentGroupIds.size + currentMemberIds.size}개 선택
                </div>
              </div>
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="이름으로 좁히기 (선택)"
                className="w-full rounded-md bg-hover px-3 py-1.5 text-xs text-foreground-strong placeholder:text-subtle-foreground outline-none focus:ring-1 focus:ring-orange-500"
              />
              <div className="max-h-80 overflow-y-auto rounded-md border border-control bg-hover">
                {loading && (
                  <div className="px-3 py-4 text-center text-xs text-subtle-foreground">불러오는 중...</div>
                )}
                {!loading && filteredGroups.length === 0 && filteredUsers.length === 0 && (
                  <div className="px-3 py-4 text-center text-xs text-subtle-foreground">
                    {filter ? '검색 결과 없음' : '클래스에 사용자·그룹 없음'}
                  </div>
                )}
                {filteredGroups.length > 0 && (
                  <>
                    <div className="sticky top-0 z-10 bg-hover px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-subtle-foreground border-b border-control">
                      그룹 {filteredGroups.length}
                    </div>
                    {filteredGroups.map((g) => {
                      const checked = currentGroupIds.has(g.id);
                      const pending = pendingGroupIds.has(g.id);
                      return (
                        <label
                          key={`group-${g.id}`}
                          className={`flex items-center gap-2 px-3 py-2 text-sm text-hover-foreground ${
                            canEdit && !pending ? 'cursor-pointer hover:bg-control' : 'cursor-default'
                          } ${checked ? 'bg-orange-500/10' : ''} ${pending ? 'opacity-60' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!canEdit || pending}
                            onChange={() => void toggleGroupMembership(g.id)}
                            className="h-4 w-4 rounded border-control-strong bg-modal text-orange-500 focus:ring-orange-500 focus:ring-offset-0 disabled:opacity-50"
                          />
                          <span className="flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold text-white bg-orange-700/60">@@</span>
                          <div className="min-w-0 flex-1">
                            <div className="truncate">{g.name}</div>
                            <div className="truncate text-[10px] text-subtle-foreground">@@{g.slug} · 멤버 {g.memberCount}명</div>
                          </div>
                        </label>
                      );
                    })}
                  </>
                )}
                {filteredUsers.length > 0 && (
                  <>
                    <div className="sticky top-0 z-10 bg-hover px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-subtle-foreground border-b border-t border-control">
                      사용자 {filteredUsers.length}
                    </div>
                    {filteredUsers.map((u) => {
                      const checked = currentMemberIds.has(u.id);
                      const pending = pendingUserIds.has(u.id);
                      return (
                        <label
                          key={`user-${u.id}`}
                          className={`flex items-center gap-2 px-3 py-2 text-sm text-hover-foreground ${
                            canEdit && !pending ? 'cursor-pointer hover:bg-control' : 'cursor-default'
                          } ${checked ? 'bg-blue-500/10' : ''} ${pending ? 'opacity-60' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!canEdit || pending}
                            onChange={() => void toggleUserMembership(u.id)}
                            className="h-4 w-4 rounded border-control-strong bg-modal text-blue-500 focus:ring-blue-500 focus:ring-offset-0 disabled:opacity-50"
                          />
                          <span className="flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold text-foreground-strong bg-control-strong">{u.name.charAt(0)}</span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1 truncate">
                              <span className="truncate">{u.name}</span>
                              {u.emailPrefix && (
                                <span className="truncate font-mono text-[10px] text-subtle-foreground">{u.emailPrefix}</span>
                              )}
                            </div>
                            <div className="text-[10px] text-subtle-foreground">{u.role}</div>
                          </div>
                        </label>
                      );
                    })}
                  </>
                )}
              </div>
              {!canEdit && (
                <div className="text-[11px] text-subtle-foreground">
                  체크된 항목이 이 채널에 접근 가능한 사용자·그룹입니다. 편집 권한이 없어 변경할 수 없습니다.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
