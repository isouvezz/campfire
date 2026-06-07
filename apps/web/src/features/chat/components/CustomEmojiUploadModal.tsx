'use client';

import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import {
  CUSTOM_EMOJI_ALLOWED_MIME,
  CUSTOM_EMOJI_MAX_BYTES,
  isValidCustomEmojiName,
} from '@campfire/shared';
import { useCustomEmojiCtx } from './CustomEmojiContext';
import { useToast } from '@/components/ui/Toast';
import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

type Tab = 'upload' | 'list';

export function CustomEmojiUploadModal({ isOpen, onClose }: Props) {
  const { classId, items, reload } = useCustomEmojiCtx();
  const { toast } = useToast();
  const [tab, setTab] = useState<Tab>('upload');

  // 등록 폼 상태
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 삭제 로딩 상태 (id별)
  const [deletingIds, setDeletingIds] = useState<Set<string>>(new Set());

  const focusTrapRef = useFocusTrap<HTMLDivElement>();
  useEscClose(onClose);

  if (!isOpen || typeof document === 'undefined') return null;

  const nameValid = isValidCustomEmojiName(name);
  const canSubmit = file !== null && nameValid && !submitting;

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null;
    if (!f) return;

    if (!(CUSTOM_EMOJI_ALLOWED_MIME as readonly string[]).includes(f.type)) {
      toast('PNG, WebP, JPEG, GIF 파일만 업로드할 수 있습니다', 'error');
      return;
    }
    if (f.size > CUSTOM_EMOJI_MAX_BYTES) {
      toast(`파일 크기가 ${(CUSTOM_EMOJI_MAX_BYTES / 1024).toFixed(0)}KB를 초과합니다`, 'error');
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(f);
    setPreviewUrl(URL.createObjectURL(f));
  }

  async function handleSubmit() {
    if (!canSubmit || !classId) return;
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('file', file!);
      fd.append('name', name);
      const res = await fetch(`/api/v1/classes/${classId}/custom-emoji`, { method: 'POST', body: fd });
      if (res.ok) {
        window.dispatchEvent(new CustomEvent('custom-emoji-changed'));
        void reload();
        toast('이모지가 등록되었습니다', 'success');
        setFile(null);
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setPreviewUrl(null);
        setName('');
        if (fileInputRef.current) fileInputRef.current.value = '';
      } else {
        const body = await res.json() as { error?: { message?: string } };
        const msg = body.error?.message ?? '이모지 등록에 실패했습니다';
        toast(msg, 'error');
      }
    } catch {
      toast('네트워크 오류가 발생했습니다', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string) {
    if (!classId) return;
    setDeletingIds((prev) => new Set(prev).add(id));
    try {
      const res = await fetch(`/api/v1/classes/${classId}/custom-emoji/${id}`, { method: 'DELETE' });
      if (res.ok) {
        window.dispatchEvent(new CustomEvent('custom-emoji-changed'));
        void reload();
        toast('이모지가 삭제되었습니다', 'success');
      } else if (res.status === 403) {
        toast('삭제 권한이 없습니다', 'error');
      } else {
        toast('이모지 삭제에 실패했습니다', 'error');
      }
    } catch {
      toast('네트워크 오류가 발생했습니다', 'error');
    } finally {
      setDeletingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center bg-black/60 p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        ref={focusTrapRef}
        role="dialog"
        aria-modal="true"
        aria-label="커스텀 이모지 관리"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[90vh] flex flex-col rounded-xl border border-border-strong bg-surface shadow-2xl"
      >
        {/* 헤더 */}
        <div className="flex items-center justify-between border-b border-border-strong px-5 py-4">
          <h2 className="text-lg font-semibold text-foreground-strong">커스텀 이모지</h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-control hover:text-foreground-strong"
            aria-label="닫기"
          >
            <X size={18} />
          </button>
        </div>

        {/* 탭 */}
        <div className="flex border-b border-border-strong">
          {(['upload', 'list'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-1 py-2.5 text-sm font-medium transition-colors ${
                tab === t
                  ? 'border-b-2 border-orange-500 text-foreground-strong'
                  : 'text-muted-foreground hover:text-foreground-bright'
              }`}
            >
              {t === 'upload' ? '이모지 등록' : `목록 (${items.length})`}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {tab === 'upload' && (
            <div className="space-y-4">
              {/* 파일 선택 + 미리보기 */}
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  이미지 파일
                </label>
                <div className="flex items-center gap-3">
                  {previewUrl && (
                    <img
                      src={previewUrl}
                      alt="미리보기"
                      className="h-12 w-12 rounded object-contain bg-control"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-lg border border-dashed border-control-strong px-4 py-2 text-sm text-muted-foreground hover:border-muted-foreground hover:text-foreground-bright transition-colors"
                  >
                    {file ? file.name : '파일 선택'}
                  </button>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/webp,image/jpeg,image/gif"
                  className="hidden"
                  onChange={handleFileChange}
                />
                <p className="mt-1 text-xs text-subtle-foreground">
                  PNG, WebP, JPEG, GIF · 최대 {(CUSTOM_EMOJI_MAX_BYTES / 1024).toFixed(0)}KB
                </p>
              </div>

              {/* 이모지 이름 */}
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  이모지 이름
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="예: campfire_logo"
                  maxLength={31}
                  className={`w-full rounded-lg bg-surface-panel px-3 py-2.5 text-sm text-foreground-strong placeholder-faint-foreground focus:outline-none focus:ring-1 ${
                    name && !nameValid ? 'focus:ring-red-500 ring-1 ring-red-500/50' : 'focus:ring-orange-500'
                  }`}
                />
                <p className={`mt-1 text-xs ${name && !nameValid ? 'text-red-600 dark:text-red-400' : 'text-subtle-foreground'}`}>
                  소문자/숫자/_ /- 2~31자, 숫자·소문자로 시작
                </p>
              </div>

              <div className="flex justify-end">
                <button
                  onClick={() => void handleSubmit()}
                  disabled={!canSubmit}
                  className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting ? '등록 중…' : '등록'}
                </button>
              </div>
            </div>
          )}

          {tab === 'list' && (
            <div className="space-y-2">
              {items.length === 0 ? (
                <p className="py-8 text-center text-sm text-subtle-foreground">등록된 커스텀 이모지가 없습니다</p>
              ) : (
                items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-3 rounded-lg bg-surface-panel px-3 py-2.5"
                  >
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      className="h-8 w-8 rounded object-contain bg-control flex-shrink-0"
                    />
                    <span className="flex-1 text-sm text-foreground-bright font-mono">:{item.name}:</span>
                    <button
                      onClick={() => void handleDelete(item.id)}
                      disabled={deletingIds.has(item.id)}
                      className="text-xs text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 disabled:opacity-50 disabled:cursor-not-allowed px-2 py-1 rounded hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                    >
                      {deletingIds.has(item.id) ? '삭제 중…' : '삭제'}
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
