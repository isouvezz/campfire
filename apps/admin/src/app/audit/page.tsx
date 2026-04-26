'use client';

import { useCallback, useEffect, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { DataTable, type Column } from '@/components/DataTable';
import { SearchInput } from '@/components/SearchInput';
import { FileText } from 'lucide-react';

interface AuditLogItem {
  id: string;
  action: string;
  target: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
  user: { name: string; email: string } | null;
}

const ACTION_TYPES = [
  'all',
  'USER_CREATE',
  'USER_UPDATE',
  'USER_DELETE',
  'CLASS_CREATE',
  'CLASS_UPDATE',
  'CLASS_DELETE',
  'MEMBER_ADD',
  'MEMBER_REMOVE',
  'CHANNEL_CREATE',
  'CHANNEL_DELETE',
  'SETTING_UPDATE',
  'LOGIN',
  'LOGOUT',
] as const;

export default function AuditPage() {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [actionFilter, setActionFilter] = useState('all');
  const [userSearch, setUserSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const loadLogs = useCallback(async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (actionFilter !== 'all') params.set('action', actionFilter);
      if (userSearch) params.set('user', userSearch);
      if (dateFrom) params.set('from', dateFrom);
      if (dateTo) params.set('to', dateTo);
      const qs = params.toString();
      const res = await fetch(`/admin/api/v1/admin/audit${qs ? `?${qs}` : ''}`);
      if (res.ok) {
        const json = await res.json();
        setLogs(json.data ?? []);
      }
    } catch { /* ignore */ }
    setIsLoading(false);
  }, [actionFilter, userSearch, dateFrom, dateTo]);

  useEffect(() => { loadLogs(); }, [loadLogs]);

  const columns: Column<AuditLogItem>[] = [
    {
      key: 'createdAt', label: '시간',
      render: (r) => (
        <span className="whitespace-nowrap text-zinc-400">
          {new Date(r.createdAt).toLocaleString('ko-KR')}
        </span>
      ),
    },
    {
      key: 'user', label: '사용자',
      render: (r) => r.user ? (
        <span className="text-white">{r.user.name}</span>
      ) : (
        <span className="text-zinc-600">시스템</span>
      ),
    },
    {
      key: 'action', label: '액션',
      render: (r) => (
        <span className="rounded bg-zinc-700 px-2 py-0.5 font-mono text-xs text-zinc-300">{r.action}</span>
      ),
    },
    { key: 'target', label: '대상', render: (r) => <span className="text-zinc-400">{r.target ?? '-'}</span> },
    {
      key: 'details', label: '상세',
      render: (r) => r.details ? (
        <span className="max-w-xs truncate text-xs text-zinc-500" title={JSON.stringify(r.details)}>
          {JSON.stringify(r.details).slice(0, 60)}
        </span>
      ) : '-',
    },
  ];

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="audit" />
      <main className="flex-1 p-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white">감사 로그</h1>
          <p className="mt-1 text-sm text-zinc-500">시스템 활동 기록 조회</p>
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-3">
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none"
          >
            {ACTION_TYPES.map((a) => (
              <option key={a} value={a}>{a === 'all' ? '전체 액션' : a}</option>
            ))}
          </select>

          <div className="w-56">
            <SearchInput value={userSearch} onChange={setUserSearch} placeholder="사용자 검색..." />
          </div>

          <div className="flex items-center gap-2">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none"
            />
            <span className="text-zinc-600">~</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none"
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={logs}
          isLoading={isLoading}
          emptyMessage="감사 로그가 없습니다"
          emptyIcon={FileText}
        />
      </main>
    </div>
  );
}
