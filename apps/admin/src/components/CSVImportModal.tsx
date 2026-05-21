'use client';

import { useState, useRef } from 'react';
import { Upload, X, AlertCircle, CheckCircle } from 'lucide-react';
import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';

interface CSVImportModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  requiredColumns: string[];
  onImport: (rows: Record<string, string>[]) => Promise<{ success: number; failed: number; errors?: string[] }>;
  onClose: () => void;
}

function parseCSV(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const lines = text.trim().split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return { headers: [], rows: [] };

  const headers = lines[0]!.split(',').map((h) => h.trim().replace(/^["']|["']$/g, ''));
  const rows = lines.slice(1).map((line) => {
    const values = line.split(',').map((v) => v.trim().replace(/^["']|["']$/g, ''));
    const row: Record<string, string> = {};
    headers.forEach((h, i) => { row[h] = values[i] ?? ''; });
    return row;
  });

  return { headers, rows };
}

export function CSVImportModal({ isOpen, title, description, requiredColumns, onImport, onClose }: CSVImportModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<{ headers: string[]; rows: Record<string, string>[] } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<{ success: number; failed: number; errors?: string[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function handleClose() {
    setFile(null);
    setParsed(null);
    setErrors([]);
    setResult(null);
    onClose();
  }

  useEscClose(handleClose);
  const focusTrapRef = useFocusTrap<HTMLDivElement>();

  if (!isOpen) return null;

  function handleFile(f: File) {
    setFile(f);
    setResult(null);
    setErrors([]);

    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      const data = parseCSV(text);

      // 필수 컬럼 검증
      const missing = requiredColumns.filter((c) => !data.headers.includes(c));
      if (missing.length > 0) {
        setErrors([`필수 컬럼 누락: ${missing.join(', ')}`]);
        setParsed(null);
        return;
      }

      setParsed(data);
    };
    reader.readAsText(f);
  }

  async function handleImport() {
    if (!parsed) return;
    setImporting(true);
    try {
      const res = await onImport(parsed.rows);
      setResult(res);
    } catch {
      setResult({ success: 0, failed: parsed.rows.length, errors: ['네트워크 오류'] });
    }
    setImporting(false);
  }

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/60 animate-fade-in" onClick={handleClose} />
      <div ref={focusTrapRef} role="dialog" aria-modal="true" className="fixed left-1/2 top-1/2 z-50 w-full max-w-2xl max-h-[80vh] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-zinc-800 bg-[#1e1f22] shadow-2xl animate-fade-in">
        {/* 헤더 */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-white">{title}</h2>
            <p className="mt-0.5 text-xs text-zinc-500">{description}</p>
          </div>
          <button onClick={handleClose} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white">
            <X size={18} />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {/* 파일 업로드 */}
          {!result && (
            <div
              onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
              onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) handleFile(f); }}
              className="flex flex-col items-center gap-3 rounded-lg border-2 border-dashed border-zinc-700 bg-zinc-900/50 p-8 text-center hover:border-zinc-600 transition-colors cursor-pointer"
              onClick={() => fileRef.current?.click()}
            >
              <Upload size={32} className="text-zinc-500" />
              <div>
                <p className="text-sm text-zinc-300">{file ? file.name : 'CSV 파일을 드래그하거나 클릭하여 선택'}</p>
                <p className="mt-1 text-xs text-zinc-600">필수 컬럼: {requiredColumns.join(', ')}</p>
              </div>
              <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
            </div>
          )}

          {/* 에러 */}
          {errors.length > 0 && (
            <div className="flex items-start gap-2 rounded-lg bg-red-950/50 px-4 py-3 text-sm text-red-400">
              <AlertCircle size={16} className="mt-0.5 shrink-0" />
              <div>{errors.map((e, i) => <p key={i}>{e}</p>)}</div>
            </div>
          )}

          {/* 미리보기 */}
          {parsed && !result && (
            <>
              <div className="text-xs text-zinc-500">{parsed.rows.length}건 파싱됨</div>
              <div className="max-h-60 overflow-auto rounded-lg border border-zinc-800">
                <table className="w-full text-xs">
                  <thead className="bg-zinc-800/50 text-zinc-400">
                    <tr>
                      <th className="px-3 py-2 text-left">#</th>
                      {parsed.headers.map((h) => (
                        <th key={h} className="px-3 py-2 text-left">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.rows.slice(0, 20).map((row, i) => (
                      <tr key={i} className="border-t border-zinc-800/50">
                        <td className="px-3 py-1.5 text-zinc-600">{i + 1}</td>
                        {parsed.headers.map((h) => (
                          <td key={h} className="px-3 py-1.5 text-zinc-300">{row[h]}</td>
                        ))}
                      </tr>
                    ))}
                    {parsed.rows.length > 20 && (
                      <tr className="border-t border-zinc-800/50">
                        <td colSpan={parsed.headers.length + 1} className="px-3 py-2 text-center text-zinc-600">
                          ... 외 {parsed.rows.length - 20}건
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* 결과 */}
          {result && (
            <div className="space-y-3">
              <div className="flex items-center gap-3 rounded-lg bg-zinc-800/50 p-4">
                <CheckCircle size={20} className="text-green-400" />
                <div>
                  <p className="text-sm font-medium text-white">임포트 완료</p>
                  <p className="text-xs text-zinc-400">성공: {result.success}건, 실패: {result.failed}건</p>
                </div>
              </div>
              {result.errors && result.errors.length > 0 && (
                <div className="max-h-40 overflow-auto rounded-lg bg-red-950/30 p-3 text-xs text-red-400">
                  {result.errors.map((e, i) => <p key={i}>{e}</p>)}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 하단 버튼 */}
        <div className="flex justify-end gap-3 border-t border-zinc-800 px-6 py-4">
          <button onClick={handleClose} className="rounded-lg px-4 py-2 text-sm text-zinc-400 hover:bg-zinc-800 hover:text-white">
            {result ? '닫기' : '취소'}
          </button>
          {parsed && !result && (
            <button
              onClick={handleImport}
              disabled={importing}
              className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-50"
            >
              {importing ? '처리 중...' : `${parsed.rows.length}건 임포트`}
            </button>
          )}
        </div>
      </div>
    </>
  );
}

// CSV 내보내기 유틸
export function downloadCSV(data: Record<string, unknown>[], filename: string) {
  if (data.length === 0) return;
  const headers = Object.keys(data[0]!);
  const csv = [
    headers.join(','),
    ...data.map((row) => headers.map((h) => {
      const val = String(row[h] ?? '');
      return val.includes(',') || val.includes('"') ? `"${val.replace(/"/g, '""')}"` : val;
    }).join(',')),
  ].join('\n');

  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
