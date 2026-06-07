'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Download, Copy, Check } from 'lucide-react';
import { isNativeMobile, pushBackHandler } from '@/lib/mobile-bridge';
import { useToast } from '@/components/ui/Toast';

interface TextPreviewModalProps {
  fileName: string;
  url: string;
  onClose: () => void;
}

export function TextPreviewModal({ fileName, url, onClose }: TextPreviewModalProps) {
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { toast } = useToast();
  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => () => { if (copyTimerRef.current) clearTimeout(copyTimerRef.current); }, []);

  // 본문 전체 복사 — 미리보기용으로 이미 받아둔 content 재사용(추가 fetch 없음).
  function handleCopy(): void {
    if (content === null) return;
    navigator.clipboard.writeText(content).then(() => {
      setCopied(true);
      toast('복사됨', 'success');
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1500);
    }).catch(() => toast('복사 실패', 'error'));
  }

  // 즉시 다운로드 — content로 Blob 생성 후 동일 출처 objectURL로 다운로드.
  // (원본 URL은 크로스오리진이라 a[download]가 무시돼 새 탭이 열리던 문제 회피.)
  function handleDownload(): void {
    if (content === null) return;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objectUrl);
  }

  useEffect(() => {
    let cancelled = false;
    setContent(null);
    setError(false);
    fetch(`/api/v1/attachments/preview?url=${encodeURIComponent(url)}`)
      .then((res) => {
        if (!res.ok) throw new Error('load failed');
        return res.text();
      })
      .then((text) => { if (!cancelled) setContent(text); })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [url]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // 네이티브 안드로이드 백버튼 — 미리보기가 열려 있으면 앱 종료 대신 닫는다(열려 있을 때만 마운트됨).
  useEffect(() => {
    if (!isNativeMobile()) return;
    return pushBackHandler(() => { onClose(); return true; });
  }, [onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-2xl flex-col rounded-lg bg-surface-panel shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-label={fileName}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border-strong px-4 py-3">
          <span className="truncate text-sm font-medium text-foreground-bright">{fileName}</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleCopy}
              disabled={content === null}
              className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-control hover:text-foreground-strong disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="본문 전체 복사"
            >
              {copied ? <Check size={16} className="text-emerald-600 dark:text-emerald-400" /> : <Copy size={16} />}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              disabled={content === null}
              className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-control hover:text-foreground-strong disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="다운로드"
            >
              <Download size={16} />
            </button>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-control hover:text-foreground-strong"
              aria-label="닫기"
            >
              <X size={16} />
            </button>
          </div>
        </div>
        <div className="overflow-auto px-4 py-3">
          {error ? (
            <p className="py-8 text-center text-sm text-subtle-foreground">불러오지 못했습니다. 다운로드로 확인해 주세요.</p>
          ) : content === null ? (
            <p className="py-8 text-center text-sm text-subtle-foreground">불러오는 중…</p>
          ) : (
            <pre className="whitespace-pre-wrap break-words text-sm text-foreground-bright">{content}</pre>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
