'use client';

import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Hash, Megaphone, Mic, X } from 'lucide-react';
import { useChannelCategories } from '@/features/chat/hooks/useChannelCategories';
import { useCreateChannelCategory } from '@/features/chat/hooks/useCreateChannelCategory';
import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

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
    categoryId: string | null;
  }) => void;
}

interface ClassUser {
  id: string;
  name: string;
  emailPrefix?: string;
  role: string;
}
interface ClassGroup {
  id: string;
  name: string;
  slug: string;
  memberCount: number;
}

export function CreateChannelModal({ isOpen, classId, onClose, onCreate }: CreateChannelModalProps) {
  const [name, setName] = useState('');
  const [type, setType] = useState<'TEXT' | 'ANNOUNCEMENT' | 'VOICE'>('TEXT');
  const [isPrivate, setIsPrivate] = useState(false);
  const [allowManagerBypass, setAllowManagerBypass] = useState(true);
  const [selectedMemberIds, setSelectedMemberIds] = useState<Set<string>>(new Set());
  const [selectedGroupIds, setSelectedGroupIds] = useState<Set<string>>(new Set());
  const [users, setUsers] = useState<ClassUser[]>([]);
  const [groups, setGroups] = useState<ClassGroup[]>([]);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmState, setConfirmState] = useState<{ message: string; onConfirm: () => void; confirmLabel?: string } | null>(null);
  // 사용자 섹션은 default collapse — 클래스에 50~100명일 때 그룹 영역이 가려지는 문제 방지.
  // filter 입력 시 자동 expand로 검색 결과 노출.
  const [usersExpanded, setUsersExpanded] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // 카테고리: '' = 기본(null), 카테고리 id, 또는 '__new__' = 새로 만들기
  const [categorySelect, setCategorySelect] = useState<string>('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const { data: categoriesData } = useChannelCategories(classId);
  const categories = categoriesData?.categories ?? [];
  const createCategory = useCreateChannelCategory(classId);

  useEffect(() => {
    if (isOpen) {
      setName('');
      setType('TEXT');
      setIsPrivate(false);
      setAllowManagerBypass(true);
      setSelectedMemberIds(new Set());
      setSelectedGroupIds(new Set());
      setFilter('');
      setUsers([]);
      setGroups([]);
      setCategorySelect('');
      setNewCategoryName('');
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isOpen]);

  useEscClose(onClose);
  const focusTrapRef = useFocusTrap<HTMLDivElement>();

  // private 토글 시 전체 사용자·그룹 fetch (검색 X, 즉시 리스트)
  useEffect(() => {
    if (!isPrivate || !classId) {
      setUsers([]);
      setGroups([]);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    async function load() {
      try {
        const [usersRes, groupsRes] = await Promise.all([
          fetch(`/api/v1/users/search?q=&classId=${classId}`, { signal: controller.signal }),
          fetch(`/api/v1/classes/${classId}/groups/suggestions?q=`, { signal: controller.signal }),
        ]);
        const usersJson: { data: ClassUser[] } = usersRes.ok ? await usersRes.json() : { data: [] };
        const groupsJson: { data: ClassGroup[] } = groupsRes.ok ? await groupsRes.json() : { data: [] };
        setUsers(usersJson.data);
        setGroups(groupsJson.data);
      } catch { /* aborted */ }
      finally { setLoading(false); }
    }
    load();
    return () => controller.abort();
  }, [isPrivate, classId]);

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

  async function doCreate(trimmed: string) {
    setSubmitting(true);
    try {
      // 카테고리 결정: '' = 기본(null), '__new__' = 신규 생성 후 그 id, 그 외 = 기존 id
      let resolvedCategoryId: string | null = null;
      if (categorySelect === '__new__') {
        const newName = newCategoryName.trim();
        if (!newName) return;
        try {
          const res = await createCategory.mutateAsync(newName);
          resolvedCategoryId = res.category.id;
        } catch {
          return;
        }
      } else if (categorySelect) {
        resolvedCategoryId = categorySelect;
      }

      onCreate({
        name: trimmed,
        type,
        isPrivate,
        allowManagerBypass: isPrivate ? allowManagerBypass : true,
        initialMemberIds: isPrivate ? [...selectedMemberIds] : [],
        initialGroupIds: isPrivate ? [...selectedGroupIds] : [],
        categoryId: resolvedCategoryId,
      });
      setName(''); setType('TEXT'); setIsPrivate(false);
      setAllowManagerBypass(true);
      setSelectedMemberIds(new Set()); setSelectedGroupIds(new Set());
      setFilter(''); setUsers([]); setGroups([]);
      setCategorySelect(''); setNewCategoryName('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    // 비공개 채널인데 멤버·그룹 0개면 본인만 보이는 고립 채널이 됨 — 사용자 실수 방지 confirm.
    if (isPrivate && selectedMemberIds.size === 0 && selectedGroupIds.size === 0) {
      setConfirmState({
        message: '선택된 멤버·그룹이 없습니다. 본인만 접근 가능한 채널이 생성됩니다. 계속하시겠습니까?',
        confirmLabel: '생성',
        onConfirm: () => { setConfirmState(null); void doCreate(trimmed); },
      });
      return;
    }
    void doCreate(trimmed);
  }

  function toggleUser(id: string) {
    setSelectedMemberIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function toggleGroup(id: string) {
    setSelectedGroupIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  if (typeof document === 'undefined') return null;
  return createPortal(
    <>
      {/* 오버레이 */}
      <div className="fixed inset-0 z-50 bg-black/60 animate-fade-in" onClick={onClose} />

      {/* 모달 */}
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div ref={focusTrapRef} role="dialog" aria-modal="true" aria-label="채널 만들기" className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl bg-surface shadow-2xl" onClick={(e) => e.stopPropagation()}>
          {/* 헤더 */}
          <div className="flex items-center justify-between border-b border-border-strong px-5 py-4">
            <h2 className="text-lg font-semibold text-foreground-strong">채널 만들기</h2>
            <button onClick={onClose} className="rounded-lg p-1.5 text-muted-foreground hover:bg-control hover:text-foreground-strong" aria-label="닫기">
              <X size={18} />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="px-5 py-4 space-y-5">
            {/* 채널 유형 */}
            <div>
              <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                채널 유형
              </label>
              <div className="space-y-2">
                <label
                  className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors ${
                    type === 'TEXT'
                      ? 'border-orange-500 bg-orange-500/10'
                      : 'border-control hover:border-control-strong hover:bg-control/30'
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
                    type === 'TEXT' ? 'bg-orange-500/20 text-orange-600 dark:text-orange-400' : 'bg-control text-muted-foreground'
                  }`}>
                    <Hash size={18} />
                  </div>
                  <div>
                    <div className={`text-sm font-medium ${type === 'TEXT' ? 'text-foreground-strong' : 'text-hover-foreground'}`}>
                      텍스트
                    </div>
                    <div className="text-xs text-subtle-foreground">메시지, 이미지, 파일을 공유할 수 있습니다</div>
                  </div>
                </label>

                <label
                  className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors ${
                    type === 'ANNOUNCEMENT'
                      ? 'border-orange-500 bg-orange-500/10'
                      : 'border-control hover:border-control-strong hover:bg-control/30'
                  }`}
                >
                  <input
                    type="radio"
                    name="channelType"
                    value="ANNOUNCEMENT"
                    checked={type === 'ANNOUNCEMENT'}
                    onChange={() => setType('ANNOUNCEMENT')}
                    className="sr-only"
                  />
                  <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                    type === 'ANNOUNCEMENT' ? 'bg-orange-500/20 text-orange-600 dark:text-orange-400' : 'bg-control text-muted-foreground'
                  }`}>
                    <Megaphone size={18} />
                  </div>
                  <div>
                    <div className={`text-sm font-medium ${type === 'ANNOUNCEMENT' ? 'text-foreground-strong' : 'text-hover-foreground'}`}>
                      공지
                    </div>
                    <div className="text-xs text-subtle-foreground">강사·조교·매니저만 게시할 수 있는 공지 채널</div>
                  </div>
                </label>

                <label
                  className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors ${
                    type === 'VOICE'
                      ? 'border-orange-500 bg-orange-500/10'
                      : 'border-control hover:border-control-strong hover:bg-control/30'
                  }`}
                >
                  <input
                    type="radio"
                    name="channelType"
                    value="VOICE"
                    checked={type === 'VOICE'}
                    onChange={() => { setType('VOICE'); setCategorySelect(''); setNewCategoryName(''); }}
                    className="sr-only"
                  />
                  <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                    type === 'VOICE' ? 'bg-orange-500/20 text-orange-600 dark:text-orange-400' : 'bg-control text-muted-foreground'
                  }`}>
                    <Mic size={18} />
                  </div>
                  <div>
                    <div className={`text-sm font-medium ${type === 'VOICE' ? 'text-foreground-strong' : 'text-hover-foreground'}`}>
                      화상
                    </div>
                    <div className="text-xs text-subtle-foreground">화상, 음성, 화면 공유로 대화할 수 있습니다</div>
                  </div>
                </label>
              </div>
            </div>

            {/* 채널 이름 */}
            <div>
              <label htmlFor="channelName" className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                채널 이름
              </label>
              <div className="flex items-center gap-2 rounded-lg bg-surface-panel px-3 py-2.5">
                {type === 'TEXT' ? (
                  <Hash size={16} className="flex-shrink-0 text-subtle-foreground" />
                ) : (
                  <Mic size={16} className="flex-shrink-0 text-subtle-foreground" />
                )}
                <input
                  ref={inputRef}
                  id="channelName"
                  name="channelName"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="새 채널"
                  maxLength={50}
                  className="flex-1 bg-transparent text-sm text-foreground-strong placeholder-faint-foreground focus:outline-none"
                />
              </div>
            </div>

            {/* 카테고리 — 음성 채널은 카테고리 그룹핑 대상이 아니므로(사이드바 별도 섹션) 숨김 */}
            {type !== 'VOICE' && (
            <div>
              <label htmlFor="channelCategory" className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                카테고리
              </label>
              <select
                id="channelCategory"
                name="channelCategory"
                value={categorySelect}
                onChange={(e) => setCategorySelect(e.target.value)}
                className="w-full rounded-lg bg-surface-panel px-3 py-2.5 text-sm text-foreground-strong outline-none focus:ring-1 focus:ring-orange-500"
              >
                <option value="">채널 (기본)</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>{cat.name}</option>
                ))}
                <option value="__new__">+ 새 카테고리 만들기</option>
              </select>
              {categorySelect === '__new__' && (
                <input
                  id="newCategoryName"
                  name="newCategoryName"
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="새 카테고리 이름"
                  maxLength={50}
                  className="mt-2 w-full rounded-lg bg-surface-panel px-3 py-2.5 text-sm text-foreground-strong placeholder-faint-foreground outline-none focus:ring-1 focus:ring-orange-500"
                />
              )}
            </div>
            )}

            {/* 비공개 토글 */}
            <div className="rounded-lg bg-surface-panel px-4 py-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium text-foreground-bright">비공개 채널</div>
                  <div className="text-xs text-subtle-foreground">선택된 멤버만 이 채널을 볼 수 있습니다</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isPrivate}
                  onClick={() => setIsPrivate((v) => !v)}
                  className={`relative h-6 w-11 rounded-full transition-colors ${
                    isPrivate ? 'bg-orange-500' : 'bg-control-strong'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      isPrivate ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* 비공개일 때만 노출 — 비공개 토글과 같은 뎁스로 분리해 가독성 ↑ */}
            {isPrivate && (
              <div className="rounded-lg bg-surface-panel px-4 py-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-foreground-bright">관리자 자동 접근 허용</div>
                    <div className="text-xs text-subtle-foreground">강사·조교·매니저가 멤버 추가 없이 이 채널을 볼 수 있습니다</div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={allowManagerBypass}
                    onClick={() => setAllowManagerBypass((v) => !v)}
                    className={`relative h-6 w-11 rounded-full transition-colors ${
                      allowManagerBypass ? 'bg-orange-500' : 'bg-control-strong'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                        allowManagerBypass ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>
            )}

            {isPrivate && (
              <div className="rounded-lg bg-surface-panel px-4 py-3">
                <div className="flex items-center justify-between mb-2">
                  <div className="text-sm font-medium text-foreground-bright">멤버·그룹 초대</div>
                  <div className="text-xs text-subtle-foreground">
                    선택 {selectedGroupIds.size + selectedMemberIds.size}개
                  </div>
                </div>
                <input
                  type="text"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="이름으로 좁히기 (선택)"
                  className="w-full rounded-md bg-hover px-3 py-1.5 text-xs text-foreground-strong placeholder:text-subtle-foreground outline-none focus:ring-1 focus:ring-orange-500 mb-2"
                />
                <div className="max-h-72 overflow-y-auto rounded-md border border-control bg-hover">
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
                          <div className="sticky top-0 bg-hover px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-subtle-foreground border-b border-control">
                            그룹 {filteredGroups.length}
                          </div>
                          {filteredGroups.map((g) => {
                            const checked = selectedGroupIds.has(g.id);
                            return (
                              <label
                                key={`group-${g.id}`}
                                className={`flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-sm text-hover-foreground hover:bg-control ${
                                  checked ? 'bg-orange-500/10' : ''
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleGroup(g.id)}
                                  className="h-4 w-4 rounded border-control-strong bg-modal text-orange-500 focus:ring-orange-500 focus:ring-offset-0"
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
                          <button
                            type="button"
                            onClick={() => setUsersExpanded((v) => !v)}
                            className="sticky top-0 z-10 flex w-full items-center justify-between bg-hover px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-subtle-foreground border-b border-t border-control hover:text-hover-foreground"
                          >
                            <span>사용자 {filteredUsers.length} {filter && '(filtered)'}</span>
                            <span>{(usersExpanded || filter.trim()) ? '▾' : '▸'}</span>
                          </button>
                          {(usersExpanded || filter.trim()) && filteredUsers.map((u) => {
                            const checked = selectedMemberIds.has(u.id);
                            return (
                              <label
                                key={`user-${u.id}`}
                                className={`flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-sm text-hover-foreground hover:bg-control ${
                                  checked ? 'bg-blue-500/10' : ''
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleUser(u.id)}
                                  className="h-4 w-4 rounded border-control-strong bg-modal text-blue-500 focus:ring-blue-500 focus:ring-offset-0"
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
                </div>
              )}

            {/* 하단 버튼 */}
            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg px-4 py-2 text-sm text-muted-foreground hover:text-foreground-strong"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={submitting || !name.trim() || (categorySelect === '__new__' && !newCategoryName.trim()) || createCategory.isPending}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                채널 만들기
              </button>
            </div>
          </form>
        </div>
      </div>
      {confirmState && (
        <ConfirmDialog
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          onConfirm={confirmState.onConfirm}
          onCancel={() => setConfirmState(null)}
        />
      )}
    </>,
    document.body,
  );
}
