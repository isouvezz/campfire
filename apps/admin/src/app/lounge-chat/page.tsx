'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { Breadcrumb } from '@/components/Breadcrumb';
import { SearchInput } from '@/components/SearchInput';
import { formatDateKR } from '@/lib/constants';
import { MessageSquare, Trash2, RefreshCw, ChevronDown } from 'lucide-react';

interface LoungeChatItem {
  id: string;
  classId: string;
  className: string;
  userId: string;
  userName: string;
  userRole: string;
  text: string;
  createdAt: string;
  deletedAt: string | null;
}

const ROLE_COLORS: Record<string, string> = {
  INSTRUCTOR: 'text-yellow-400',
  ASSISTANT: 'text-cyan-400',
  MANAGER: 'text-blue-400',
  MENTOR: 'text-green-400',
  STUDENT: 'text-zinc-300',
  ADMIN: 'text-red-400',
};

const ROLE_LABELS: Record<string, string> = {
  INSTRUCTOR: '강사',
  ASSISTANT: '보조강사',
  MANAGER: '매니저',
  MENTOR: '멘토',
  STUDENT: '학생',
  ADMIN: '관리자',
};

interface ClassOption { id: string; name: string }

export default function LoungeChatPage() {
  const [messages, setMessages] = useState<LoungeChatItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Cleanup confirm timer on unmount
  useEffect(() => {
    return () => { if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current); };
  }, []);

  // Filters
  const [classId, setClassId] = useState('');
  const [userId, setUserId] = useState('');
  const [q, setQ] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [includeDeleted, setIncludeDeleted] = useState(false);

  // Load class list for filter dropdown
  useEffect(() => {
    fetch('/admin/api/v1/admin/classes')
      .then((r) => r.json())
      .then((j: { data?: ClassOption[] }) => {
        if (j.data) setClasses(j.data);
      })
      .catch(() => {});
  }, []);

  function buildQS(cursor?: string | null) {
    const params = new URLSearchParams();
    if (classId) params.set('classId', classId);
    if (userId) params.set('userId', userId);
    if (q) params.set('q', q);
    if (dateFrom) params.set('from', new Date(dateFrom).toISOString());
    // I2: 종료일은 KST 23:59:59 기준. Node 서버는 UTC이므로 +09:00 명시
    if (dateTo) params.set('to', new Date(`${dateTo}T23:59:59+09:00`).toISOString());
    if (includeDeleted) params.set('includeDeleted', 'true');
    if (cursor) params.set('cursor', cursor);
    params.set('limit', '50');
    return params.toString();
  }

  // I4: cursor passed explicitly to avoid stale closure when handleSearch resets cursor
  const loadMessages = useCallback(async (append: boolean, cursor: string | null) => {
    setIsLoading(true);
    try {
      const qs = buildQS(cursor);
      const res = await fetch(`/admin/api/v1/admin/lounge-chat?${qs}`);
      if (res.ok) {
        const json = await res.json() as { data: { messages: LoungeChatItem[]; hasMore: boolean; nextCursor: string | null } };
        setMessages((prev) => append ? [...prev, ...json.data.messages] : json.data.messages);
        setHasMore(json.data.hasMore);
        setNextCursor(json.data.nextCursor);
      }
    } catch { /* ignore */ }
    setIsLoading(false);
  }, [classId, userId, q, dateFrom, dateTo, includeDeleted]);

  const handleSearch = useCallback(() => {
    setNextCursor(null);
    setMessages([]);
    loadMessages(false, null);
  }, [classId, userId, q, dateFrom, dateTo, includeDeleted, loadMessages]);

  const handleDeleteClick = useCallback(async (id: string) => {
    if (confirmingId === id) {
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
      setConfirmingId(null);
      const res = await fetch(`/admin/api/v1/admin/lounge-chat?id=${id}`, { method: 'DELETE' });
      if (res.ok) {
        setMessages((prev) => prev.map((m) => m.id === id ? { ...m, deletedAt: new Date().toISOString() } : m));
      }
    } else {
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
      setConfirmingId(id);
      confirmTimerRef.current = setTimeout(() => setConfirmingId(null), 1500);
    }
  }, [confirmingId]);

  return (
    <div className="flex h-screen overflow-hidden bg-zinc-950 text-white">
      <AdminSidebar active="lounge-chat" />
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Header */}
        <header className="flex items-center gap-3 border-b border-zinc-800 bg-[#1e1f22] px-6 py-4">
          <MessageSquare size={18} className="text-orange-400" />
          <div>
            <h1 className="text-base font-semibold text-white">라운지 채팅</h1>
            <Breadcrumb items={[{ label: '라운지 채팅' }]} />
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-6">
          {/* Filter bar */}
          <div className="mb-5 rounded-xl border border-zinc-800 bg-[#2c2e35] p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {/* Class select */}
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-500">클래스</label>
                <select
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-white focus:border-orange-500 focus:outline-none"
                >
                  <option value="">전체</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>

              {/* userId input */}
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-500">사용자 ID</label>
                <SearchInput
                  value={userId}
                  onChange={setUserId}
                  placeholder="UUID 입력"
                />
              </div>

              {/* q input */}
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-500">메시지 검색</label>
                <SearchInput
                  value={q}
                  onChange={setQ}
                  placeholder="내용 검색"
                />
              </div>

              {/* Date from */}
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-500">시작일</label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-white focus:border-orange-500 focus:outline-none"
                />
              </div>

              {/* Date to */}
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-500">종료일</label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-white focus:border-orange-500 focus:outline-none"
                />
              </div>

              {/* includeDeleted */}
              <div className="flex items-end">
                <label className="flex cursor-pointer items-center gap-2 pb-2 text-sm text-zinc-400 hover:text-zinc-200">
                  <input
                    type="checkbox"
                    checked={includeDeleted}
                    onChange={(e) => setIncludeDeleted(e.target.checked)}
                    className="h-4 w-4 rounded border-zinc-600 bg-zinc-800 accent-orange-500"
                  />
                  삭제된 메시지 포함
                </label>
              </div>

              {/* Search button */}
              <div className="flex items-end">
                <button
                  onClick={handleSearch}
                  disabled={isLoading}
                  className="flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-50 transition-colors"
                >
                  <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
                  조회
                </button>
              </div>
            </div>
          </div>

          {/* Results table */}
          <div className="rounded-xl border border-zinc-800 bg-[#2c2e35]">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-zinc-800 text-left text-zinc-500">
                    <th className="px-4 py-3 text-xs font-medium uppercase tracking-wider">시간</th>
                    <th className="px-4 py-3 text-xs font-medium uppercase tracking-wider">클래스</th>
                    <th className="px-4 py-3 text-xs font-medium uppercase tracking-wider">사용자</th>
                    <th className="px-4 py-3 text-xs font-medium uppercase tracking-wider">메시지</th>
                    <th className="px-4 py-3 text-xs font-medium uppercase tracking-wider">상태</th>
                    <th className="w-12 px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/50">
                  {isLoading && messages.length === 0 ? (
                    Array.from({ length: 5 }, (_, i) => (
                      <tr key={i} className="border-t border-zinc-800">
                        {Array.from({ length: 6 }, (__, j) => (
                          <td key={j} className="px-4 py-3">
                            <div className="h-3 w-20 animate-pulse rounded bg-zinc-700/50" />
                          </td>
                        ))}
                      </tr>
                    ))
                  ) : messages.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-16 text-center">
                        <div className="flex flex-col items-center text-zinc-600">
                          <MessageSquare size={32} className="mb-3 opacity-30" />
                          <p className="text-sm">조건에 맞는 메시지가 없습니다</p>
                          <p className="mt-1 text-xs">필터를 변경하고 조회하세요</p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    messages.map((m) => {
                      const isDeleted = m.deletedAt !== null;
                      return (
                        <tr
                          key={m.id}
                          className={`transition-colors hover:bg-zinc-800/30 ${isDeleted ? 'opacity-50' : ''}`}
                        >
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-zinc-500">
                            {formatDateKR(m.createdAt)}
                          </td>
                          <td className="max-w-[120px] truncate px-4 py-3 text-zinc-400">
                            {m.className}
                          </td>
                          <td className="px-4 py-3">
                            <div>
                              <span className={`font-medium ${ROLE_COLORS[m.userRole] ?? 'text-zinc-300'}`}>
                                {m.userName}
                              </span>
                              <span className="ml-1.5 text-xs text-zinc-600">
                                {ROLE_LABELS[m.userRole] ?? m.userRole}
                              </span>
                            </div>
                          </td>
                          <td className="max-w-xs px-4 py-3">
                            <span
                              className={`block max-w-[300px] truncate ${isDeleted ? 'line-through text-zinc-600' : 'text-zinc-200'}`}
                              title={m.text}
                            >
                              {m.text}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            {isDeleted ? (
                              <span className="rounded-full bg-red-500/10 px-2 py-0.5 text-xs text-red-400">
                                삭제됨
                              </span>
                            ) : (
                              <span className="rounded-full bg-green-500/10 px-2 py-0.5 text-xs text-green-400">
                                정상
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {!isDeleted && (
                              <button
                                onClick={() => { handleDeleteClick(m.id).catch(() => {}); }}
                                className={`rounded p-1 transition-colors ${confirmingId === m.id ? 'bg-red-500/20 text-red-400 font-medium text-xs px-2' : 'text-zinc-600 hover:text-red-400'}`}
                                title={confirmingId === m.id ? '한 번 더 클릭하면 삭제' : '삭제'}
                              >
                                {confirmingId === m.id ? '삭제?' : <Trash2 size={14} />}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Load more */}
            {hasMore && (
              <div className="border-t border-zinc-800 p-4 text-center">
                <button
                  onClick={() => loadMessages(true, nextCursor)}
                  disabled={isLoading}
                  className="flex items-center gap-2 mx-auto rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-400 hover:border-zinc-600 hover:text-zinc-200 disabled:opacity-50 transition-colors"
                >
                  <ChevronDown size={14} />
                  더 보기
                </button>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
