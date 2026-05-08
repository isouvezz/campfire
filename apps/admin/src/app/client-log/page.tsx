'use client';

import { useCallback, useEffect, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { DataTable, type Column } from '@/components/DataTable';
import { SearchInput } from '@/components/SearchInput';
import { Breadcrumb } from '@/components/Breadcrumb';
import { Activity, ChevronDown, ChevronRight } from 'lucide-react';
import { formatDateKR } from '@/lib/constants';
import {
  LEVELS,
  SOURCES,
  buildClientLogQueryString,
  buildContextPreview,
  getLevelBadge,
  isContextEmpty,
  levelOptionLabel,
  sourceOptionLabel,
  stringifyContextValue,
  type ClientLogLevel,
  type ClientLogSource,
} from './_lib';

interface ClientLogItem {
  id: string;
  userId: string | null;
  level: ClientLogLevel;
  source: ClientLogSource;
  message: string;
  context: Record<string, unknown> | null;
  createdAt: string;
  user: { name: string; email: string } | null;
}

function ContextCell({ context }: { context: Record<string, unknown> | null }) {
  const [expanded, setExpanded] = useState(false);

  if (isContextEmpty(context)) {
    return <span className="text-zinc-600">-</span>;
  }

  const entries = Object.entries(context!);
  const preview = buildContextPreview(context);

  return (
    <div className="max-w-xs">
      <button
        onClick={(e) => { e.stopPropagation(); setExpanded(!expanded); }}
        className="flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
      >
        {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        <span>{expanded ? '접기' : '자세히'}</span>
      </button>
      {expanded ? (
        <div className="mt-2 space-y-1 rounded-lg border border-zinc-800 bg-zinc-900/60 p-2.5">
          {entries.map(([key, value]) => (
            <div key={key} className="flex gap-2 text-xs">
              <span className="shrink-0 font-medium text-zinc-400">{key}:</span>
              <span className="text-zinc-500 break-all">{stringifyContextValue(value)}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-0.5 truncate text-xs text-zinc-600">{preview}</p>
      )}
    </div>
  );
}

export default function ClientLogPage() {
  const [logs, setLogs] = useState<ClientLogItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [level, setLevel] = useState<string>('all');
  const [source, setSource] = useState<string>('all');
  const [userSearch, setUserSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const loadLogs = useCallback(async () => {
    setIsLoading(true);
    try {
      const qs = buildClientLogQueryString({ level, source, userSearch, dateFrom, dateTo });
      const res = await fetch(`/admin/api/v1/admin/client-log${qs ? `?${qs}` : ''}`);
      if (res.ok) {
        const json = await res.json();
        setLogs(json.data ?? []);
      }
    } catch { /* ignore */ }
    setIsLoading(false);
  }, [level, source, userSearch, dateFrom, dateTo]);

  useEffect(() => { loadLogs(); }, [loadLogs]);

  const columns: Column<ClientLogItem>[] = [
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
    {
      key: 'context', label: '컨텍스트', sortable: false,
      render: (r) => <ContextCell context={r.context} />,
    },
  ];

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="client-log" />
      <main className="flex-1 p-8">
        <Breadcrumb items={[{ label: '대시보드', href: '/' }, { label: '클라이언트 로그' }]} />
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white">클라이언트 로그</h1>
          <p className="mt-1 text-sm text-zinc-500">화상·음성·소켓 사고 추적용. 90일 retention.</p>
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
        </div>

        <DataTable
          columns={columns}
          data={logs}
          isLoading={isLoading}
          emptyMessage="클라이언트 로그가 없습니다"
          emptyDescription="선택한 필터 조건에 해당하는 로그가 없습니다"
          emptyIcon={Activity}
        />
      </main>
    </div>
  );
}
