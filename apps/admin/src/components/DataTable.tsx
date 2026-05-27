'use client';

import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Inbox, ChevronUp, ChevronDown, ChevronsUpDown, ChevronLeft, ChevronRight } from 'lucide-react';

export interface Column<T> {
  key: string;
  label: string;
  sortable?: boolean;
  render?: (row: T) => ReactNode;
}

interface SortState {
  key: string;
  direction: 'asc' | 'desc';
}

interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  isLoading?: boolean;
  emptyMessage?: string;
  emptyDescription?: string;
  emptyIcon?: React.ElementType;
  emptyAction?: { label: string; onClick: () => void };
  onRowClick?: (row: T) => void;
  pageSize?: number;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function DataTable<T extends Record<string, any>>({
  columns,
  data,
  isLoading = false,
  emptyMessage = '데이터가 없습니다',
  emptyDescription,
  emptyIcon: EmptyIcon = Inbox,
  emptyAction,
  onRowClick,
  pageSize = 20,
}: DataTableProps<T>) {
  const [sort, setSort] = useState<SortState | null>(null);
  const [page, setPage] = useState(0);

  // Reset to page 0 when data length changes (e.g. after filter/reload)
  const prevLengthRef = useRef(data.length);
  useEffect(() => {
    if (data.length !== prevLengthRef.current) {
      prevLengthRef.current = data.length;
      setPage(0);
    }
  }, [data.length]);

  const sortedData = useMemo(() => {
    if (!sort) return data;
    const sorted = [...data].sort((a, b) => {
      const aVal = a[sort.key];
      const bVal = b[sort.key];
      if (aVal == null && bVal == null) return 0;
      if (aVal == null) return 1;
      if (bVal == null) return -1;
      if (typeof aVal === 'number' && typeof bVal === 'number') {
        return sort.direction === 'asc' ? aVal - bVal : bVal - aVal;
      }
      const aStr = String(aVal);
      const bStr = String(bVal);
      const cmp = aStr.localeCompare(bStr, 'ko');
      return sort.direction === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [data, sort]);

  const totalPages = Math.max(1, Math.ceil(sortedData.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const paginatedData = sortedData.slice(safePage * pageSize, (safePage + 1) * pageSize);
  const showPagination = data.length > pageSize;

  const handleSort = (key: string, sortable?: boolean) => {
    if (sortable === false) return;
    setSort((prev) => {
      if (prev?.key === key) {
        if (prev.direction === 'asc') return { key, direction: 'desc' };
        return null; // third click clears sort
      }
      return { key, direction: 'asc' };
    });
    setPage(0);
  };

  const renderSortIcon = (col: Column<T>) => {
    if (col.sortable === false) return null;
    const isActive = sort?.key === col.key;
    if (!isActive) {
      return <ChevronsUpDown size={12} className="ml-1 inline text-zinc-600" />;
    }
    return sort?.direction === 'asc'
      ? <ChevronUp size={12} className="ml-1 inline text-orange-400" />
      : <ChevronDown size={12} className="ml-1 inline text-orange-400" />;
  };

  if (isLoading) {
    return (
      <div className="overflow-hidden rounded-xl border border-zinc-800">
        <table className="w-full">
          <thead>
            <tr className="border-b border-zinc-800 bg-[#1e1f22]">
              {columns.map((col) => (
                <th key={col.key} className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-zinc-500">
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: 5 }).map((_, i) => (
              <tr key={i} className="border-b border-zinc-800/50 bg-[#2c2e35]">
                {columns.map((col) => (
                  <td key={col.key} className="px-4 py-3">
                    <div className="h-4 w-24 animate-pulse rounded bg-zinc-700" />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (data.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-800 bg-[#2c2e35] py-20">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-zinc-800/60">
          <EmptyIcon size={28} className="text-zinc-500" />
        </div>
        <p className="text-base font-medium text-zinc-400">{emptyMessage}</p>
        {emptyDescription && (
          <p className="mt-1.5 text-sm text-zinc-600">{emptyDescription}</p>
        )}
        {emptyAction && (
          <button
            onClick={emptyAction.onClick}
            className="mt-4 rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-orange-500"
          >
            {emptyAction.label}
          </button>
        )}
      </div>
    );
  }

  // Build page number buttons
  const pageNumbers: number[] = [];
  if (showPagination) {
    const maxButtons = 7;
    if (totalPages <= maxButtons) {
      for (let i = 0; i < totalPages; i++) pageNumbers.push(i);
    } else {
      pageNumbers.push(0);
      let start = Math.max(1, safePage - 2);
      let end = Math.min(totalPages - 2, safePage + 2);
      if (safePage < 3) { start = 1; end = 4; }
      if (safePage > totalPages - 4) { start = totalPages - 5; end = totalPages - 2; }
      if (start > 1) pageNumbers.push(-1); // ellipsis
      for (let i = start; i <= end; i++) pageNumbers.push(i);
      if (end < totalPages - 2) pageNumbers.push(-2); // ellipsis
      pageNumbers.push(totalPages - 1);
    }
  }

  return (
    <div className="overflow-hidden rounded-xl border border-zinc-800">
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-zinc-800 bg-[#1e1f22]">
              {columns.map((col) => (
                <th
                  key={col.key}
                  onClick={() => handleSort(col.key, col.sortable)}
                  className={`px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-zinc-500 select-none ${
                    col.sortable !== false ? 'cursor-pointer hover:text-zinc-300 transition-colors' : ''
                  } ${sort?.key === col.key ? 'text-zinc-300' : ''}`}
                >
                  {col.label}
                  {renderSortIcon(col)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paginatedData.map((row) => (
              <tr
                key={(row as Record<string, unknown>)['id'] as string ?? JSON.stringify(row)}
                onClick={() => onRowClick?.(row)}
                className={`border-b border-zinc-800/50 bg-[#2c2e35] transition-colors hover:bg-zinc-800/40 ${
                  onRowClick ? 'cursor-pointer' : ''
                }`}
              >
                {columns.map((col) => (
                  <td key={col.key} className="px-4 py-3 text-sm text-zinc-300">
                    {col.render ? col.render(row) : String(row[col.key] ?? '')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showPagination && (
        <div className="flex items-center justify-between border-t border-zinc-800 bg-[#1e1f22] px-4 py-3">
          <span className="text-xs text-zinc-500">
            {data.length}건 중 {safePage * pageSize + 1}-{Math.min((safePage + 1) * pageSize, data.length)} 표시
          </span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={safePage === 0}
              className="rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-zinc-500"
            >
              <ChevronLeft size={14} />
            </button>
            {pageNumbers.map((pn, idx) =>
              pn < 0 ? (
                <span key={`e${idx}`} className="px-1 text-xs text-zinc-600">...</span>
              ) : (
                <button
                  key={pn}
                  onClick={() => setPage(pn)}
                  className={`min-w-[28px] rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                    pn === safePage
                      ? 'bg-orange-600 text-white'
                      : 'text-zinc-500 hover:bg-zinc-800 hover:text-white'
                  }`}
                >
                  {pn + 1}
                </button>
              ),
            )}
            <button
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={safePage >= totalPages - 1}
              className="rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-zinc-500"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
