'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Users, BookOpen, MessageSquare, Hash, Plus, ArrowLeft, RefreshCw, Activity } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';

interface Stats { userCount: number; classCount: number; messageCount: number; channelCount: number; todayMessages: number }
interface ClassItem { id: string; name: string; description: string | null; memberCount: number; channelCount: number; createdAt: string }
interface UserItem { id: string; name: string; email: string; globalRole: string; createdAt: string }

function StatSkeleton() {
  return (
    <div className="animate-pulse rounded-lg border border-zinc-800 bg-[#2c2e35] p-4">
      <div className="flex items-center gap-2">
        <div className="h-3 w-3 rounded bg-zinc-700" />
        <div className="h-3 w-16 rounded bg-zinc-700" />
      </div>
      <div className="mt-3 h-7 w-12 rounded bg-zinc-700" />
    </div>
  );
}

function TableSkeleton({ cols }: { cols: number }) {
  return (
    <>
      {[1, 2, 3, 4, 5].map((i) => (
        <tr key={i} className="border-t border-zinc-800">
          {Array.from({ length: cols }, (_, j) => (
            <td key={j} className="px-4 py-3">
              <div className="h-3 w-20 animate-pulse rounded bg-zinc-700/50" />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export default function AdminPage() {
  const { data: session } = useSession();
  const router = useRouter();
  const { toast } = useToast();
  const [stats, setStats] = useState<Stats | null>(null);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [activeSection, setActiveSection] = useState<'dashboard' | 'classes' | 'users'>('dashboard');
  const [newClassName, setNewClassName] = useState('');
  const [isLoadingStats, setIsLoadingStats] = useState(true);
  const [isLoadingClasses, setIsLoadingClasses] = useState(true);
  const [isLoadingUsers, setIsLoadingUsers] = useState(true);

  const isAdmin = session?.user?.role === 'ADMIN';

  useEffect(() => {
    if (session && !isAdmin) {
      router.push('/');
    }
  }, [session, isAdmin, router]);

  const loadStats = useCallback(async () => {
    setIsLoadingStats(true);
    try {
      const res = await fetch('/api/v1/admin/stats');
      if (res.ok) setStats((await res.json()).data);
      else toast('통계 로드 실패', 'error');
    } catch { toast('통계 로드 실패', 'error'); }
    setIsLoadingStats(false);
  }, [toast]);

  const loadClasses = useCallback(async () => {
    setIsLoadingClasses(true);
    try {
      const res = await fetch('/api/v1/admin/classes');
      if (res.ok) setClasses((await res.json()).data);
      else toast('클래스 목록 로드 실패', 'error');
    } catch { toast('클래스 목록 로드 실패', 'error'); }
    setIsLoadingClasses(false);
  }, [toast]);

  const loadUsers = useCallback(async () => {
    setIsLoadingUsers(true);
    try {
      const res = await fetch('/api/v1/admin/users');
      if (res.ok) setUsers((await res.json()).data);
      else toast('유저 목록 로드 실패', 'error');
    } catch { toast('유저 목록 로드 실패', 'error'); }
    setIsLoadingUsers(false);
  }, [toast]);

  useEffect(() => { loadStats(); loadClasses(); loadUsers(); }, [loadStats, loadClasses, loadUsers]);

  async function handleCreateClass() {
    if (!newClassName.trim()) return;
    const res = await fetch('/api/v1/admin/classes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newClassName.trim() }),
    });
    if (res.ok) {
      toast('클래스가 생성되었습니다', 'success');
      setNewClassName('');
      loadClasses();
      loadStats();
    } else {
      toast('생성 실패', 'error');
    }
  }

  if (!isAdmin) return null;

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      {/* 헤더 */}
      <header className="border-b border-zinc-800 bg-[#2c2e35] px-6 py-4">
        <div className="flex items-center gap-4">
          <button onClick={() => router.push('/')} className="rounded p-1 text-zinc-400 hover:text-white">
            <ArrowLeft size={20} />
          </button>
          <h1 className="text-lg font-bold">Campfire 관리자</h1>
        </div>
      </header>

      <div className="flex">
        {/* 사이드 네비 */}
        <nav className="w-48 border-r border-zinc-800 bg-[#2c2e35] p-3">
          {[
            { id: 'dashboard' as const, label: '대시보드', icon: Hash },
            { id: 'classes' as const, label: '클래스 관리', icon: BookOpen },
            { id: 'users' as const, label: '유저 관리', icon: Users },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => setActiveSection(item.id)}
                className={`flex w-full items-center gap-2 rounded px-3 py-2 text-sm transition-colors ${
                  activeSection === item.id ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
                }`}
              >
                <Icon size={16} />
                <span>{item.label}</span>
              </button>
            );
          })}
          <Link
            href="/admin/monitoring"
            className="mt-2 flex w-full items-center gap-2 rounded px-3 py-2 text-sm text-zinc-400 transition-colors hover:bg-zinc-800/50 hover:text-zinc-200"
          >
            <Activity size={16} />
            <span>실시간 모니터링</span>
          </Link>
        </nav>

        {/* 메인 컨텐츠 */}
        <main className="flex-1 p-6">
          {activeSection === 'dashboard' && (
            <div>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-semibold">시스템 현황</h2>
                <button onClick={loadStats} className="rounded-lg p-1.5 text-zinc-500 hover:text-zinc-300 transition-colors" title="새로고침">
                  <RefreshCw size={16} className={isLoadingStats ? 'animate-spin' : ''} />
                </button>
              </div>

              {isLoadingStats && !stats ? (
                <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
                  {[1, 2, 3, 4, 5].map((i) => <StatSkeleton key={i} />)}
                </div>
              ) : stats ? (
                <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
                  {[
                    { label: '전체 유저', value: stats.userCount, icon: Users },
                    { label: '클래스', value: stats.classCount, icon: BookOpen },
                    { label: '채널', value: stats.channelCount, icon: Hash },
                    { label: '전체 메시지', value: stats.messageCount, icon: MessageSquare },
                    { label: '오늘 메시지', value: stats.todayMessages, icon: MessageSquare },
                  ].map((stat) => {
                    const Icon = stat.icon;
                    return (
                      <div key={stat.label} className="rounded-lg border border-zinc-800 bg-[#2c2e35] p-4 transition-colors hover:border-zinc-700">
                        <div className="flex items-center gap-2 text-zinc-500">
                          <Icon size={14} />
                          <span className="text-xs">{stat.label}</span>
                        </div>
                        <div className="mt-2 text-2xl font-bold">{stat.value.toLocaleString()}</div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-16 text-zinc-500">
                  <Hash size={32} className="mb-3 opacity-30" />
                  <p className="text-sm">통계를 불러올 수 없습니다</p>
                  <button onClick={loadStats} className="mt-3 rounded-lg bg-orange-600 px-4 py-2 text-sm text-white hover:bg-orange-500">다시 시도</button>
                </div>
              )}
            </div>
          )}

          {activeSection === 'classes' && (
            <div>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-semibold">클래스 관리</h2>
                <div className="flex gap-2">
                  <input
                    value={newClassName}
                    onChange={(e) => setNewClassName(e.target.value)}
                    placeholder="새 클래스 이름"
                    className="rounded bg-zinc-800 px-3 py-1.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-1 focus:ring-orange-500"
                    onKeyDown={(e) => e.key === 'Enter' && handleCreateClass()}
                  />
                  <button onClick={handleCreateClass} className="flex items-center gap-1 rounded bg-orange-600 px-3 py-1.5 text-sm text-white hover:bg-orange-500">
                    <Plus size={14} />
                    <span>생성</span>
                  </button>
                </div>
              </div>
              <div className="overflow-hidden rounded-lg border border-zinc-800">
                <table className="w-full text-sm">
                  <thead className="bg-[#2c2e35] text-left text-zinc-500">
                    <tr>
                      <th className="px-4 py-2">이름</th>
                      <th className="px-4 py-2">멤버</th>
                      <th className="px-4 py-2">채널</th>
                      <th className="px-4 py-2">생성일</th>
                    </tr>
                  </thead>
                  <tbody>
                    {isLoadingClasses && classes.length === 0 ? (
                      <TableSkeleton cols={4} />
                    ) : classes.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-12 text-center">
                          <div className="flex flex-col items-center text-zinc-500">
                            <BookOpen size={28} className="mb-2 opacity-30" />
                            <p className="text-sm">등록된 클래스가 없습니다</p>
                            <p className="mt-1 text-xs text-zinc-600">위에서 새 클래스를 생성하세요</p>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      classes.map((c) => (
                        <tr key={c.id} className="border-t border-zinc-800 hover:bg-zinc-800/30 transition-colors">
                          <td className="px-4 py-2 font-medium text-white">{c.name}</td>
                          <td className="px-4 py-2 text-zinc-400">{c.memberCount}명</td>
                          <td className="px-4 py-2 text-zinc-400">{c.channelCount}개</td>
                          <td className="px-4 py-2 text-zinc-500">{new Date(c.createdAt).toLocaleDateString('ko-KR')}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeSection === 'users' && (
            <div>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-semibold">유저 관리</h2>
                <span className="text-xs text-zinc-500">{users.length}명</span>
              </div>
              <div className="overflow-hidden rounded-lg border border-zinc-800">
                <table className="w-full text-sm">
                  <thead className="bg-[#2c2e35] text-left text-zinc-500">
                    <tr>
                      <th className="px-4 py-2">이름</th>
                      <th className="px-4 py-2">이메일</th>
                      <th className="px-4 py-2">역할</th>
                      <th className="px-4 py-2">가입일</th>
                    </tr>
                  </thead>
                  <tbody>
                    {isLoadingUsers && users.length === 0 ? (
                      <TableSkeleton cols={4} />
                    ) : users.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-12 text-center">
                          <div className="flex flex-col items-center text-zinc-500">
                            <Users size={28} className="mb-2 opacity-30" />
                            <p className="text-sm">등록된 유저가 없습니다</p>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      users.map((u) => (
                        <tr key={u.id} className="border-t border-zinc-800 hover:bg-zinc-800/30 transition-colors">
                          <td className="px-4 py-2 font-medium text-white">{u.name}</td>
                          <td className="px-4 py-2 text-zinc-400">{u.email}</td>
                          <td className="px-4 py-2">
                            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              u.globalRole === 'ADMIN' ? 'bg-red-500/20 text-red-400' :
                              u.globalRole === 'BOT' ? 'bg-purple-500/20 text-purple-400' :
                              'bg-zinc-500/20 text-zinc-400'
                            }`}>{u.globalRole}</span>
                          </td>
                          <td className="px-4 py-2 text-zinc-500">{new Date(u.createdAt).toLocaleDateString('ko-KR')}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
