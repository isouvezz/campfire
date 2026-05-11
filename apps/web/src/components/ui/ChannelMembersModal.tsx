'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

interface Member {
  id: string;
  name: string;
  avatarUrl: string | null;
}
interface Group {
  id: string;
  name: string;
  slug: string;
  memberCount: number;
}

interface ChannelMembersModalProps {
  isOpen: boolean;
  channelId: string;
  classId: string;
  canEdit: boolean;  // INSTRUCTOR/ASSISTANT/MANAGER/ADMIN에서만 true
  onClose: () => void;
}

export function ChannelMembersModal({ isOpen, channelId, classId, canEdit, onClose }: ChannelMembersModalProps) {
  const [members, setMembers] = useState<Member[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [allowManagerBypass, setAllowManagerBypass] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<
    { kind: 'user' | 'group'; id: string; label: string; sublabel?: string }[]
  >([]);

  // 초기 로드
  useEffect(() => {
    if (!isOpen || !channelId) return;
    async function load() {
      const res = await fetch(`/api/v1/channels/${channelId}/access`);
      if (!res.ok) return;
      const json = await res.json() as { data: { members: Member[]; groups: Group[]; allowManagerBypass: boolean } };
      setMembers(json.data.members);
      setGroups(json.data.groups);
      setAllowManagerBypass(json.data.allowManagerBypass);
    }
    void load();
  }, [isOpen, channelId]);

  // 통합 검색
  useEffect(() => {
    if (!canEdit || searchQuery.trim() === '') {
      setSearchResults([]);
      return;
    }
    const controller = new AbortController();
    async function run() {
      try {
        const [usersRes, groupsRes] = await Promise.all([
          fetch(`/api/v1/users/search?q=${encodeURIComponent(searchQuery)}&classId=${classId}`, { signal: controller.signal }),
          fetch(`/api/v1/classes/${classId}/groups/suggestions?q=${encodeURIComponent(searchQuery)}`, { signal: controller.signal }),
        ]);
        const users = usersRes.ok ? (await usersRes.json() as { data: { id: string; name: string; emailPrefix?: string }[] }).data : [];
        const groupResults = groupsRes.ok ? (await groupsRes.json() as { data: { id: string; name: string; slug: string; memberCount: number }[] }).data : [];
        setSearchResults([
          ...groupResults.map((g) => ({
            kind: 'group' as const, id: g.id, label: g.name,
            sublabel: `@@${g.slug} · 멤버 ${g.memberCount}명`,
          })),
          ...users.map((u) => ({
            kind: 'user' as const, id: u.id, label: u.name,
            sublabel: u.emailPrefix,
          })),
        ]);
      } catch { /* aborted */ }
    }
    void run();
    return () => controller.abort();
  }, [canEdit, searchQuery, classId]);

  async function toggleBypass(next: boolean) {
    const res = await fetch(`/api/v1/channels/${channelId}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ allowManagerBypass: next }),
    });
    if (res.ok) setAllowManagerBypass(next);
  }

  async function addMember(userId: string, name: string) {
    const res = await fetch(`/api/v1/channels/${channelId}/members`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    });
    if (res.ok) {
      setMembers((prev) => [...prev, { id: userId, name, avatarUrl: null }]);
    }
  }

  async function removeMember(userId: string) {
    const res = await fetch(`/api/v1/channels/${channelId}/members`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    });
    if (res.ok) setMembers((prev) => prev.filter((m) => m.id !== userId));
  }

  async function addGroup(groupId: string) {
    const res = await fetch(`/api/v1/channels/${channelId}/groups`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupIds: [groupId] }),
    });
    if (res.ok) {
      // /access 재조회로 그룹 메타 보강
      const r = await fetch(`/api/v1/channels/${channelId}/access`);
      if (r.ok) {
        const j = await r.json() as { data: { members: Member[]; groups: Group[]; allowManagerBypass: boolean } };
        setGroups(j.data.groups);
      }
    }
  }

  async function removeGroup(groupId: string) {
    const res = await fetch(`/api/v1/channels/${channelId}/groups/${groupId}`, { method: 'DELETE' });
    if (res.ok) setGroups((prev) => prev.filter((g) => g.id !== groupId));
  }

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="w-full max-w-md rounded-lg bg-[#36393f] p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">채널 멤버 관리</h2>
          <button onClick={onClose} className="text-zinc-400 hover:text-white"><X size={16} /></button>
        </div>

        <div className="space-y-3">
          {/* 자동 우회 토글 */}
          <div className="flex items-start justify-between rounded-lg bg-[#2c2e35] px-3 py-2.5">
            <div className="flex-1 pr-3">
              <div className="text-sm text-zinc-200">관리자 자동 접근 허용</div>
              <div className="mt-0.5 text-[11px] text-zinc-500">
                강사·조교·매니저가 멤버 추가 없이 이 채널을 볼 수 있습니다
              </div>
              {!allowManagerBypass && (
                <div className="mt-1.5 rounded border border-orange-700/30 bg-orange-900/20 px-2 py-1 text-[11px] text-orange-300">
                  이 채널의 메시지는 다른 관리자도 볼 수 없습니다. 다만 채널 자체는 다른 관리자가 삭제·통제하거나 자동 접근을 다시 켤 수 있습니다.
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => canEdit && void toggleBypass(!allowManagerBypass)}
              disabled={!canEdit}
              className={`relative mt-1 inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                allowManagerBypass ? 'bg-orange-500' : 'bg-zinc-600'
              } ${!canEdit ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
                allowManagerBypass ? 'translate-x-5' : 'translate-x-1'
              }`} />
            </button>
          </div>

          {/* 통합 검색 */}
          {canEdit && (
            <>
              <input
                type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="@사용자 또는 @@그룹 검색..."
                className="w-full rounded-md bg-zinc-800 px-3 py-2 text-sm text-white placeholder:text-zinc-500 outline-none focus:ring-1 focus:ring-orange-500"
              />
              {searchResults.length > 0 && (
                <ul className="max-h-40 overflow-y-auto rounded-md border border-zinc-700 bg-zinc-800">
                  {searchResults.map((r) => (
                    <li key={`${r.kind}-${r.id}`}>
                      <button
                        type="button"
                        onClick={() => {
                          if (r.kind === 'group') {
                            if (!groups.find((g) => g.id === r.id)) void addGroup(r.id);
                          } else {
                            if (!members.find((m) => m.id === r.id)) void addMember(r.id, r.label);
                          }
                          setSearchQuery('');
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-zinc-300 hover:bg-zinc-700"
                      >
                        <span className={`flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold text-white ${
                          r.kind === 'group' ? 'bg-orange-700/60' : 'bg-zinc-600'
                        }`}>{r.kind === 'group' ? '@@' : r.label.charAt(0)}</span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate">{r.label}</div>
                          {r.sublabel && <div className="truncate text-[10px] text-zinc-500">{r.sublabel}</div>}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {/* 현재 접근자 */}
          <div>
            <div className="mb-1 text-xs text-zinc-400">현재 접근자</div>
            <div className="flex flex-wrap gap-1.5">
              {groups.length === 0 && members.length === 0 && (
                <div className="text-[11px] text-zinc-500">아직 추가된 멤버나 그룹이 없습니다.</div>
              )}
              {groups.map((g) => (
                <span key={g.id} className="flex items-center gap-1 rounded bg-orange-500/20 px-2 py-0.5 text-xs text-orange-300">
                  @@{g.slug}
                  {canEdit && (
                    <button type="button" onClick={() => void removeGroup(g.id)} className="ml-0.5 text-orange-300 hover:text-white">×</button>
                  )}
                </span>
              ))}
              {members.map((m) => (
                <span key={m.id} className="flex items-center gap-1 rounded bg-blue-500/20 px-2 py-0.5 text-xs text-blue-300">
                  @{m.name}
                  {canEdit && (
                    <button type="button" onClick={() => void removeMember(m.id)} className="ml-0.5 text-blue-300 hover:text-white">×</button>
                  )}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
