'use client';

import { useCallback, useEffect, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { DataTable, type Column } from '@/components/DataTable';
import { SearchInput } from '@/components/SearchInput';
import { Breadcrumb } from '@/components/Breadcrumb';
import { Activity } from 'lucide-react';
import { formatDateKR } from '@/lib/constants';
import {
  LEVELS,
  SOURCES,
  buildClientLogQueryString,
  getLevelBadge,
  levelOptionLabel,
  sourceOptionLabel,
} from './_lib';
import { LogDetailPanel, type ClientLogDetail } from './LogDetailPanel';

export default function ClientLogPage() {
  const [logs, setLogs] = useState<ClientLogDetail[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [level, setLevel] = useState<string>('all');
  const [source, setSource] = useState<string>('all');
  const [userSearch, setUserSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [pathnameFilter, setPathnameFilter] = useState('');
  const [browserFilter, setBrowserFilter] = useState('');
  const [appVersionFilter, setAppVersionFilter] = useState('');
  const [selected, setSelected] = useState<ClientLogDetail | null>(null);

  const loadLogs = useCallback(async () => {
    setIsLoading(true);
    try {
      const qs = buildClientLogQueryString({
        level, source, userSearch, dateFrom, dateTo,
        pathname: pathnameFilter, browser: browserFilter, appVersion: appVersionFilter,
      });
      const res = await fetch(`/admin/api/v1/admin/client-log${qs ? `?${qs}` : ''}`);
      if (res.ok) {
        const json = await res.json();
        setLogs(json.data ?? []);
      }
    } catch { /* ignore */ }
    setIsLoading(false);
  }, [level, source, userSearch, dateFrom, dateTo, pathnameFilter, browserFilter, appVersionFilter]);

  useEffect(() => { loadLogs(); }, [loadLogs]);

  const columns: Column<ClientLogDetail>[] = [
    {
      key: 'createdAt', label: '시간',
      render: (r) => <span className="whitespace-nowrap text-zinc-400 text-xs">{formatDateKR(r.createdAt)}</span>,
    },
    {
      key: 'level', label: '레벨',
      render: (r) => {
        const c = getLevelBadge(r.level);
        return (
          <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase ${c.bg} ${c.text}`}>
            {r.level}
          </span>
        );
      },
    },
    {
      key: 'source', label: '소스',
      render: (r) => <span className="text-xs text-zinc-300">{r.source}</span>,
    },
    {
      key: 'pathname', label: '경로',
      render: (r) => <span className="text-xs text-zinc-400 break-all">{r.pathname ?? '-'}</span>,
    },
    {
      key: 'user', label: '사용자',
      render: (r) => r.user ? (
        <div>
          <span className="text-white">{r.user.name}</span>
          <span className="ml-1.5 text-xs text-zinc-600">{r.user.email}</span>
        </div>
      ) : (
        <span className="text-zinc-600">-</span>
      ),
    },
    {
      key: 'message', label: '메시지',
      render: (r) => <span className="text-xs text-zinc-300 break-all">{r.message}</span>,
    },
  ];

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="client-log" />
      <main className="flex-1 p-8">
        <Breadcrumb items={[{ label: '대시보드', href: '/' }, { label: '클라이언트 로그' }]} />
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white">클라이언트 로그</h1>
          <p className="mt-1 text-sm text-zinc-500">사용자 에러·사고 추적용 (자동 포착 + 진단 상세). 행 클릭 시 상세.</p>
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-3">
          <select
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none"
          >
            {LEVELS.map((l) => <option key={l} value={l}>{levelOptionLabel(l)}</option>)}
          </select>
          <select
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none"
          >
            {SOURCES.map((s) => <option key={s} value={s}>{sourceOptionLabel(s)}</option>)}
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
          <input value={pathnameFilter} onChange={(e) => setPathnameFilter(e.target.value)} placeholder="경로 (/chat...)"
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none" />
          <input value={browserFilter} onChange={(e) => setBrowserFilter(e.target.value)} placeholder="브라우저"
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none" />
          <input value={appVersionFilter} onChange={(e) => setAppVersionFilter(e.target.value)} placeholder="앱버전"
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none" />
        </div>

        <DataTable
          columns={columns}
          data={logs}
          isLoading={isLoading}
          emptyMessage="클라이언트 로그가 없습니다"
          emptyDescription="선택한 필터 조건에 해당하는 로그가 없습니다"
          emptyIcon={Activity}
          onRowClick={setSelected}
        />
        {selected && <LogDetailPanel log={selected} onClose={() => setSelected(null)} />}
      </main>
    </div>
  );
}
