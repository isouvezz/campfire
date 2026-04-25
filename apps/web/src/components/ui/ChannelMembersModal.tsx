'use client';

import { useCallback, useEffect, useState } from 'react';
import { X, UserPlus, UserMinus, Search } from 'lucide-react';
import { Avatar } from './Avatar';

interface Member {
  userId: string;
  userName: string;
  avatarUrl?: string | null;
}

interface ClassMember {
  id: string;
  name: string;
  avatarUrl?: string | null;
  role: string;
}

interface ChannelMembersModalProps {
  isOpen: boolean;
  channelId: string;
  channelName: string;
  classId: string;
  canManage: boolean;
  onClose: () => void;
}

export function ChannelMembersModal({ isOpen, channelId, channelName, classId, canManage, onClose }: ChannelMembersModalProps) {
  const [members, setMembers] = useState<Member[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<ClassMember[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // 현재 멤버 목록 로드
  const loadMembers = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/v1/channels/${channelId}/members`);
      if (res.ok) {
        const json = await res.json() as { data: Member[] };
        setMembers(json.data);
      }
    } catch { /* ignore */ }
    setIsLoading(false);
  }, [channelId]);

  useEffect(() => {
    if (isOpen) {
      loadMembers();
      setSearchQuery('');
      setSearchResults([]);
    }
  }, [isOpen, loadMembers]);

  // 클래스 멤버 검색
  useEffect(() => {
    if (!searchQuery.trim() || !isOpen) {
      setSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await fetch(`/api/v1/users/search?q=${encodeURIComponent(searchQuery)}&classId=${classId}`);
        if (res.ok) {
          const json = await res.json() as { data: ClassMember[] };
          // 이미 멤버인 사용자 제외
          const memberIds = new Set(members.map((m) => m.userId));
          setSearchResults(json.data.filter((u) => !memberIds.has(u.id)));
        }
      } catch { /* ignore */ }
      setIsSearching(false);
    }, 300);

    return () => clearTimeout(timer);
  }, [searchQuery, isOpen, classId, members]);

  async function addMember(userId: string) {
    const res = await fetch(`/api/v1/channels/${channelId}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    });
    if (res.ok) {
      await loadMembers();
      setSearchQuery('');
      setSearchResults([]);
      // 초대된 사용자에게 소켓 알림
      window.dispatchEvent(new CustomEvent('channel-member-added', {
        detail: { classId, channelId, userId, channelName },
      }));
    }
  }

  async function removeMember(userId: string) {
    const res = await fetch(`/api/v1/channels/${channelId}/members`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    });
    if (res.ok) {
      await loadMembers();
    }
  }

  // Escape로 닫기
  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/60 animate-fade-in" onClick={onClose} />

      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl bg-[#313338] shadow-2xl" onClick={(e) => e.stopPropagation()}>
          {/* 헤더 */}
          <div className="flex items-center justify-between border-b border-[#202225] px-5 py-4">
            <div>
              <h2 className="text-lg font-semibold text-white">채널 멤버</h2>
              <p className="text-xs text-zinc-500"># {channelName}</p>
            </div>
            <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-700 hover:text-white" aria-label="닫기">
              <X size={18} />
            </button>
          </div>

          <div className="px-5 py-4 space-y-4">
            {/* 멤버 초대 검색 (관리 권한 있을 때만) */}
            {canManage && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  멤버 초대
                </label>
                <div className="flex items-center gap-2 rounded-lg bg-[#2c2e35] px-3 py-2">
                  <Search size={14} className="flex-shrink-0 text-zinc-500" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="이름으로 검색..."
                    className="flex-1 bg-transparent text-sm text-white placeholder-zinc-600 focus:outline-none"
                  />
                </div>

                {/* 검색 결과 */}
                {searchResults.length > 0 && (
                  <div className="mt-2 max-h-40 overflow-y-auto rounded-lg border border-zinc-700 bg-[#2c2e35]">
                    {searchResults.map((user) => (
                      <button
                        key={user.id}
                        onClick={() => addMember(user.id)}
                        className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-zinc-800 transition-colors"
                      >
                        <Avatar userId={user.id} name={user.name} avatarUrl={user.avatarUrl} size="sm" />
                        <div className="flex-1 min-w-0">
                          <div className="text-sm text-zinc-200">{user.name}</div>
                          <div className="text-[10px] text-zinc-500">{user.role}</div>
                        </div>
                        <UserPlus size={14} className="flex-shrink-0 text-green-400" />
                      </button>
                    ))}
                  </div>
                )}
                {isSearching && (
                  <div className="mt-2 text-center text-xs text-zinc-500">검색 중...</div>
                )}
                {searchQuery.trim() && !isSearching && searchResults.length === 0 && (
                  <div className="mt-2 text-center text-xs text-zinc-500">검색 결과 없음</div>
                )}
              </div>
            )}

            {/* 현재 멤버 목록 */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                멤버 ({members.length}명)
              </label>
              {isLoading ? (
                <div className="space-y-2">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="flex items-center gap-3 px-1 py-1.5">
                      <div className="h-8 w-8 animate-pulse rounded-full bg-zinc-700" />
                      <div className="h-3 w-24 animate-pulse rounded bg-zinc-700" />
                    </div>
                  ))}
                </div>
              ) : members.length === 0 ? (
                <div className="py-4 text-center text-xs text-zinc-500">멤버가 없습니다</div>
              ) : (
                <div className="max-h-60 overflow-y-auto space-y-0.5">
                  {members.map((m) => (
                    <div key={m.userId} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-zinc-700/30">
                      <Avatar userId={m.userId} name={m.userName} avatarUrl={m.avatarUrl} size="sm" />
                      <span className="flex-1 text-sm text-zinc-200">{m.userName}</span>
                      {canManage && (
                        <button
                          onClick={() => removeMember(m.userId)}
                          className="rounded p-1 text-zinc-600 hover:bg-red-600/20 hover:text-red-400"
                          title="멤버 제거"
                        >
                          <UserMinus size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
