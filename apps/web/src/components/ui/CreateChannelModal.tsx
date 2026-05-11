'use client';

import { useState, useRef, useEffect } from 'react';
import { Hash, Mic, X } from 'lucide-react';

interface CreateChannelModalProps {
  isOpen: boolean;
  classId: string;
  onClose: () => void;
  onCreate: (input: {
    name: string;
    type: 'TEXT' | 'ANNOUNCEMENT' | 'VOICE';
    isPrivate: boolean;
    allowManagerBypass: boolean;
    initialMemberIds: string[];
    initialGroupIds: string[];
  }) => void;
}

export function CreateChannelModal({ isOpen, classId, onClose, onCreate }: CreateChannelModalProps) {
  const [name, setName] = useState('');
  const [type, setType] = useState<'TEXT' | 'ANNOUNCEMENT' | 'VOICE'>('TEXT');
  const [isPrivate, setIsPrivate] = useState(false);
  const [allowManagerBypass, setAllowManagerBypass] = useState(true);
  const [selectedMembers, setSelectedMembers] = useState<{ id: string; name: string }[]>([]);
  const [selectedGroups, setSelectedGroups] = useState<{ id: string; slug: string }[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<
    { kind: 'user' | 'group'; id: string; label: string; sublabel?: string }[]
  >([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setName('');
      setType('TEXT');
      setIsPrivate(false);
      setAllowManagerBypass(true);
      setSelectedMembers([]);
      setSelectedGroups([]);
      setSearchQuery('');
      setSearchResults([]);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isOpen]);

  // Escape로 닫기
  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // 통합 검색
  useEffect(() => {
    if (!isPrivate || searchQuery.trim() === '') {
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
        const users = usersRes.ok ? (await usersRes.json()).data : [];
        const groups = groupsRes.ok ? (await groupsRes.json()).data : [];
        setSearchResults([
          ...groups.map((g: { id: string; name: string; slug: string; memberCount: number }) => ({
            kind: 'group' as const, id: g.id, label: g.name,
            sublabel: `@@${g.slug} · 멤버 ${g.memberCount}명`,
          })),
          ...users.map((u: { id: string; name: string; emailPrefix?: string }) => ({
            kind: 'user' as const, id: u.id, label: u.name,
            sublabel: u.emailPrefix,
          })),
        ]);
      } catch { /* aborted */ }
    }
    run();
    return () => controller.abort();
  }, [isPrivate, searchQuery, classId]);

  if (!isOpen) return null;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onCreate({
      name: trimmed,
      type,
      isPrivate,
      allowManagerBypass: isPrivate ? allowManagerBypass : true,
      initialMemberIds: isPrivate ? selectedMembers.map((m) => m.id) : [],
      initialGroupIds: isPrivate ? selectedGroups.map((g) => g.id) : [],
    });
    // reset
    setName(''); setType('TEXT'); setIsPrivate(false);
    setAllowManagerBypass(true); setSelectedMembers([]); setSelectedGroups([]);
    setSearchQuery(''); setSearchResults([]);
    onClose();
  }

  return (
    <>
      {/* 오버레이 */}
      <div className="fixed inset-0 z-50 bg-black/60 animate-fade-in" onClick={onClose} />

      {/* 모달 */}
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl bg-[#313338] shadow-2xl" onClick={(e) => e.stopPropagation()}>
          {/* 헤더 */}
          <div className="flex items-center justify-between border-b border-[#202225] px-5 py-4">
            <h2 className="text-lg font-semibold text-white">채널 만들기</h2>
            <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-700 hover:text-white" aria-label="닫기">
              <X size={18} />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="px-5 py-4 space-y-5">
            {/* 채널 유형 */}
            <div>
              <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                채널 유형
              </label>
              <div className="space-y-2">
                <label
                  className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors ${
                    type === 'TEXT'
                      ? 'border-orange-500 bg-orange-500/10'
                      : 'border-zinc-700 hover:border-zinc-600 hover:bg-zinc-700/30'
                  }`}
                >
                  <input
                    type="radio"
                    name="channelType"
                    value="TEXT"
                    checked={type === 'TEXT'}
                    onChange={() => setType('TEXT')}
                    className="sr-only"
                  />
                  <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                    type === 'TEXT' ? 'bg-orange-500/20 text-orange-400' : 'bg-zinc-700 text-zinc-400'
                  }`}>
                    <Hash size={18} />
                  </div>
                  <div>
                    <div className={`text-sm font-medium ${type === 'TEXT' ? 'text-white' : 'text-zinc-300'}`}>
                      텍스트
                    </div>
                    <div className="text-xs text-zinc-500">메시지, 이미지, 파일을 공유할 수 있습니다</div>
                  </div>
                </label>

                <label
                  className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors ${
                    type === 'VOICE'
                      ? 'border-orange-500 bg-orange-500/10'
                      : 'border-zinc-700 hover:border-zinc-600 hover:bg-zinc-700/30'
                  }`}
                >
                  <input
                    type="radio"
                    name="channelType"
                    value="VOICE"
                    checked={type === 'VOICE'}
                    onChange={() => setType('VOICE')}
                    className="sr-only"
                  />
                  <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                    type === 'VOICE' ? 'bg-orange-500/20 text-orange-400' : 'bg-zinc-700 text-zinc-400'
                  }`}>
                    <Mic size={18} />
                  </div>
                  <div>
                    <div className={`text-sm font-medium ${type === 'VOICE' ? 'text-white' : 'text-zinc-300'}`}>
                      음성
                    </div>
                    <div className="text-xs text-zinc-500">음성, 영상, 화면 공유로 대화할 수 있습니다</div>
                  </div>
                </label>
              </div>
            </div>

            {/* 채널 이름 */}
            <div>
              <label htmlFor="channelName" className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                채널 이름
              </label>
              <div className="flex items-center gap-2 rounded-lg bg-[#2c2e35] px-3 py-2.5">
                {type === 'TEXT' ? (
                  <Hash size={16} className="flex-shrink-0 text-zinc-500" />
                ) : (
                  <Mic size={16} className="flex-shrink-0 text-zinc-500" />
                )}
                <input
                  ref={inputRef}
                  id="channelName"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value.toLowerCase().replace(/\s+/g, '-'))}
                  placeholder="새-채널"
                  maxLength={50}
                  className="flex-1 bg-transparent text-sm text-white placeholder-zinc-600 focus:outline-none"
                />
              </div>
            </div>

            {/* 비공개 토글 */}
            <div className="rounded-lg bg-[#2c2e35] px-4 py-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium text-zinc-200">비공개 채널</div>
                  <div className="text-xs text-zinc-500">선택된 멤버만 이 채널을 볼 수 있습니다</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isPrivate}
                  onClick={() => setIsPrivate((v) => !v)}
                  className={`relative h-6 w-11 rounded-full transition-colors ${
                    isPrivate ? 'bg-orange-500' : 'bg-zinc-600'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      isPrivate ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {isPrivate && (
                <div className="space-y-3 rounded-lg border border-zinc-700 bg-[#2c2e35]/50 p-3 mt-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-sm text-zinc-200">관리자 자동 접근 허용</div>
                      <div className="mt-0.5 text-[11px] text-zinc-500">
                        강사·조교·매니저가 멤버 추가 없이 이 채널을 볼 수 있습니다
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAllowManagerBypass((v) => !v)}
                      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                        allowManagerBypass ? 'bg-orange-500' : 'bg-zinc-600'
                      }`}
                    >
                      <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
                        allowManagerBypass ? 'translate-x-5' : 'translate-x-1'
                      }`} />
                    </button>
                  </div>

                  {/* 통합 검색 */}
                  <div className="space-y-2">
                    <label className="text-xs text-zinc-400">멤버·그룹 초대</label>
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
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
                                  if (!selectedGroups.find((g) => g.id === r.id)) {
                                    const slug = r.sublabel?.match(/^@@([^\s]+)/)?.[1] ?? r.label;
                                    setSelectedGroups((prev) => [...prev, { id: r.id, slug }]);
                                  }
                                } else {
                                  if (!selectedMembers.find((m) => m.id === r.id)) {
                                    setSelectedMembers((prev) => [...prev, { id: r.id, name: r.label }]);
                                  }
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
                    {(selectedGroups.length > 0 || selectedMembers.length > 0) && (
                      <div className="flex flex-wrap gap-1.5 pt-2">
                        {selectedGroups.map((g) => (
                          <span key={g.id} className="flex items-center gap-1 rounded bg-orange-500/20 px-2 py-0.5 text-xs text-orange-300">
                            @@{g.slug}
                            <button type="button" onClick={() => setSelectedGroups((prev) => prev.filter((x) => x.id !== g.id))} className="ml-0.5 text-orange-300 hover:text-white">×</button>
                          </span>
                        ))}
                        {selectedMembers.map((m) => (
                          <span key={m.id} className="flex items-center gap-1 rounded bg-blue-500/20 px-2 py-0.5 text-xs text-blue-300">
                            @{m.name}
                            <button type="button" onClick={() => setSelectedMembers((prev) => prev.filter((x) => x.id !== m.id))} className="ml-0.5 text-blue-300 hover:text-white">×</button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* 하단 버튼 */}
            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg px-4 py-2 text-sm text-zinc-400 hover:text-white"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={!name.trim()}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                채널 만들기
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
