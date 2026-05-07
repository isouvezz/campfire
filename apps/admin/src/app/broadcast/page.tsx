'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Breadcrumb } from '@/components/Breadcrumb';
import { RichTextEditor } from '@/components/RichTextEditor';
import { Send, CheckSquare, Square, Paperclip, X } from 'lucide-react';
import { useToast } from '@/components/Toast';

interface ClassOption {
  id: string;
  name: string;
}

interface PendingFile {
  file: File;
  uploading: boolean;
  progress?: number;
  error?: string;
  result?: { fileName: string; fileSize: number; mimeType: string; url: string };
}

const ALLOWED_FILE_ACCEPT = 'image/jpeg,image/png,image/gif,image/webp,.pdf,.txt,.csv,.json,.zip,.gz,.doc,.docx,.xls,.xlsx,.ppt,.pptx';

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

export default function BroadcastPage() {
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [selectedClassIds, setSelectedClassIds] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [showConfirm, setShowConfirm] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadClasses = useCallback(async () => {
    try {
      const res = await fetch('/admin/api/v1/admin/classes');
      if (res.ok) {
        const json = await res.json();
        setClasses((json.data ?? []).map((c: ClassOption) => ({ id: c.id, name: c.name })));
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => { loadClasses(); }, [loadClasses]);

  const toggleClass = (id: string) => {
    const next = new Set(selectedClassIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedClassIds(next);
  };

  const toggleAll = () => {
    if (selectedClassIds.size === classes.length) {
      setSelectedClassIds(new Set());
    } else {
      setSelectedClassIds(new Set(classes.map((c) => c.id)));
    }
  };

  const { toast } = useToast();

  // 파일 업로드 — web의 /api/v1/upload endpoint (nginx 같은 도메인이라 NextAuth cookie 호환)
  function uploadFile(file: File, onProgress: (pct: number) => void): Promise<PendingFile['result']> {
    return new Promise((resolve, reject) => {
      const formData = new FormData();
      formData.append('file', file);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/v1/upload');
      let lastReported = -1;
      xhr.upload.addEventListener('progress', (e) => {
        if (!e.lengthComputable) return;
        const pct = Math.round((e.loaded / e.total) * 100);
        if (pct === lastReported) return;
        lastReported = pct;
        onProgress(pct);
      });
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const json = JSON.parse(xhr.responseText) as { data: PendingFile['result'] };
            resolve(json.data);
          } catch {
            reject(new Error('업로드 응답 파싱 실패'));
          }
        } else {
          let msg = '업로드에 실패했습니다';
          try {
            const err = JSON.parse(xhr.responseText) as { error?: { message?: string } };
            if (err.error?.message) msg = err.error.message;
          } catch { /* keep default */ }
          reject(new Error(msg));
        }
      };
      xhr.onerror = () => reject(new Error('네트워크 오류'));
      xhr.send(formData);
    });
  }

  function processFiles(fileList: File[]) {
    if (fileList.length === 0) return;
    const newFiles: PendingFile[] = fileList.map((f) => ({ file: f, uploading: true, progress: 0 }));
    setFiles((prev) => [...prev, ...newFiles]);
    newFiles.forEach(async (pf) => {
      try {
        const result = await uploadFile(pf.file, (pct) => {
          setFiles((prev) => prev.map((f) => f.file === pf.file ? { ...f, progress: pct } : f));
        });
        setFiles((prev) => prev.map((f) => f.file === pf.file ? { ...f, uploading: false, progress: 100, result: result ?? undefined } : f));
      } catch (e) {
        setFiles((prev) => prev.map((f) => f.file === pf.file ? { ...f, uploading: false, error: (e instanceof Error ? e.message : '업로드 실패') } : f));
      }
    });
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files;
    if (!selected) return;
    processFiles(Array.from(selected));
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function removeFile(file: File) {
    setFiles((prev) => prev.filter((f) => f.file !== file));
  }

  const handleSend = async () => {
    setSending(true);
    setSent(false);
    try {
      const successfulAttachments = files
        .filter((f) => !f.uploading && !f.error && f.result)
        .map((f) => f.result!);
      const res = await fetch('/admin/api/v1/admin/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: message.trim(),
          classIds: Array.from(selectedClassIds),
          ...(successfulAttachments.length > 0 ? { attachments: successfulAttachments } : {}),
        }),
      });
      if (res.ok) {
        setSent(true);
        toast('공지가 전송되었습니다', 'success');
        setMessage('');
        setSelectedClassIds(new Set());
        setFiles([]);
      } else {
        // 서버가 보낸 에러 메시지 그대로 노출 — 사용자에게 원인 명시 (e.g. "선택한 클래스 없음").
        const err = await res.json().catch(() => null) as { error?: { message?: string } } | null;
        toast(err?.error?.message ?? '전송 실패', 'error');
      }
    } catch { toast('네트워크 오류로 전송 실패', 'error'); }
    setSending(false);
    setShowConfirm(false);
    setTimeout(() => setSent(false), 5000);
  };

  const isUploading = files.some((f) => f.uploading);
  const hasFileError = files.some((f) => f.error);
  const canSend = message.trim().length > 0 && selectedClassIds.size > 0 && !isUploading && !hasFileError;

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="broadcast" />
      <main className="flex-1 p-8">
        <Breadcrumb items={[{ label: '대시보드', href: '/' }, { label: '일괄 공지' }]} />
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white">일괄 공지</h1>
          <p className="mt-1 text-sm text-zinc-500">선택한 클래스에 메시지를 일괄 전송합니다</p>
        </div>

        <div className="max-w-2xl space-y-6">
          {/* Message */}
          <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-5">
            <label className="mb-2 block text-sm font-medium text-white">메시지 내용</label>
            <RichTextEditor
              value={message}
              onChange={setMessage}
              placeholder="공지 내용을 입력하세요... (굵게·기울임·목록·인용 지원)"
              disabled={sending}
            />
            <p className="mt-1 text-xs text-zinc-600">{message.length} / 2000 · 채팅창과 동일한 마크다운으로 렌더됩니다</p>
          </div>

          {/* Attachments */}
          <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-5">
            <div className="mb-3 flex items-center justify-between">
              <label className="text-sm font-medium text-white">첨부 파일 ({files.length})</label>
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={sending}
                className="flex items-center gap-1 text-xs text-orange-400 hover:text-orange-300 disabled:opacity-40"
              >
                <Paperclip size={12} /> 추가
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ALLOWED_FILE_ACCEPT}
                onChange={handleFileSelect}
                className="hidden"
              />
            </div>
            {files.length === 0 && <p className="text-xs text-zinc-600">이미지·PDF·문서 등 50MB 이하</p>}
            <div className="space-y-1.5">
              {files.map((f) => (
                <div
                  key={`${f.file.name}-${f.file.lastModified}`}
                  className="flex items-center gap-2.5 rounded-lg border border-zinc-700 bg-zinc-900/40 px-3 py-2"
                >
                  <span className="flex-1 truncate text-xs text-zinc-300">{f.file.name}</span>
                  <span className="text-[10px] text-zinc-500">{formatFileSize(f.file.size)}</span>
                  {f.uploading && (
                    <span className="text-[10px] text-orange-400">{f.progress ?? 0}%</span>
                  )}
                  {f.error && <span className="text-[10px] text-red-400">{f.error}</span>}
                  {!f.uploading && !f.error && <span className="text-[10px] text-green-400">✓</span>}
                  <button
                    onClick={() => removeFile(f.file)}
                    disabled={sending}
                    className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300 disabled:opacity-40"
                    aria-label="제거"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Class Selection */}
          <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-5">
            <div className="mb-3 flex items-center justify-between">
              <label className="text-sm font-medium text-white">대상 클래스 ({selectedClassIds.size}/{classes.length})</label>
              <button onClick={toggleAll} className="text-xs text-orange-400 hover:text-orange-300">
                {selectedClassIds.size === classes.length ? '전체 해제' : '전체 선택'}
              </button>
            </div>
            <div className="max-h-48 space-y-1 overflow-y-auto">
              {classes.map((c) => {
                const checked = selectedClassIds.has(c.id);
                return (
                  <button
                    key={c.id}
                    onClick={() => toggleClass(c.id)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
                      checked ? 'bg-orange-600/10 text-orange-400' : 'text-zinc-400 hover:bg-zinc-800'
                    }`}
                  >
                    {checked ? <CheckSquare size={16} /> : <Square size={16} className="text-zinc-600" />}
                    {c.name}
                  </button>
                );
              })}
              {classes.length === 0 && <p className="py-4 text-center text-sm text-zinc-600">클래스가 없습니다</p>}
            </div>
          </div>

          {/* Send */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => setShowConfirm(true)}
              disabled={!canSend}
              className="flex items-center gap-1.5 rounded-lg bg-orange-600 px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Send size={14} />
              공지 전송
            </button>
            {sent && <span className="text-sm text-green-400">전송 완료!</span>}
          </div>
        </div>

        <ConfirmDialog
          isOpen={showConfirm}
          title="공지 전송 확인"
          message={`${selectedClassIds.size}개 클래스의 공지 채널에 메시지를 전송합니다.`}
          confirmText={sending ? '전송 중...' : '전송'}
          onConfirm={handleSend}
          onCancel={() => setShowConfirm(false)}
        />
      </main>
    </div>
  );
}
