'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Paperclip, Send, X } from 'lucide-react';
import { MentionPopup } from './MentionPopup';

interface ChatInputProps {
  onSend: (content: string, attachments?: { fileName: string; fileSize: number; mimeType: string; url: string }[]) => Promise<void>;
  onTyping?: () => void;
  disabled?: boolean;
  classId?: string | null;
}

interface PendingFile {
  file: File;
  uploading: boolean;
  error?: string;
  result?: { fileName: string; fileSize: number; mimeType: string; url: string };
}

export interface ChatInputHandle {
  insertText: (text: string) => void;
  focus: () => void;
}

export const ChatInput = forwardRef<ChatInputHandle, ChatInputProps>(function ChatInput({ onSend, onTyping, disabled, classId }, ref) {
  const [value, setValue] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [files, setFiles] = useState<PendingFile[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useImperativeHandle(ref, () => ({
    insertText: (text: string) => {
      setValue((v) => v + text);
      // insertText 후 포커스
      requestAnimationFrame(() => textareaRef.current?.focus());
    },
    focus: () => textareaRef.current?.focus(),
  }));

  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 채널 변경 또는 disabled 해제 시 자동 포커스
  useEffect(() => {
    if (!disabled) {
      requestAnimationFrame(() => textareaRef.current?.focus());
    }
  }, [disabled, classId]);

  async function uploadFile(file: File): Promise<PendingFile['result']> {
    const formData = new FormData();
    formData.append('file', file);

    const res = await fetch('/api/v1/upload', { method: 'POST', body: formData });
    if (!res.ok) throw new Error('Upload failed');
    const json = await res.json() as { data: PendingFile['result'] };
    return json.data;
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files;
    if (!selected) return;

    const newFiles: PendingFile[] = Array.from(selected).map((f) => ({ file: f, uploading: true }));
    setFiles((prev) => [...prev, ...newFiles]);

    // 업로드 시작
    newFiles.forEach(async (pf) => {
      try {
        const result = await uploadFile(pf.file);
        setFiles((prev) =>
          prev.map((f) => f.file === pf.file ? { ...f, uploading: false, result: result ?? undefined } : f),
        );
      } catch {
        setFiles((prev) =>
          prev.map((f) => f.file === pf.file ? { ...f, uploading: false, error: 'Upload failed' } : f),
        );
      }
    });

    if (fileInputRef.current) fileInputRef.current.value = '';
    // 파일 선택 후 입력창 포커스 유지
    textareaRef.current?.focus();
  }

  function removeFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index));
    textareaRef.current?.focus();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const content = value.trim();
    const uploadedFiles = files.filter((f) => f.result).map((f) => f.result!);

    const hasUploading = files.some((f) => !f.result && !f.error);
    if ((!content && uploadedFiles.length === 0) || isSending || hasUploading) return;

    setIsSending(true);
    setValue('');
    setFiles([]);
    // 포커스를 즉시 유지 (await 전)
    textareaRef.current?.focus();

    await onSend(content || '📎', uploadedFiles.length > 0 ? uploadedFiles : undefined);
    setIsSending(false);

    // 전송 완료 후에도 포커스 재확보
    requestAnimationFrame(() => textareaRef.current?.focus());
  }

  function checkMention(newValue: string) {
    const lastAt = newValue.lastIndexOf('@');
    if (lastAt >= 0) {
      const afterAt = newValue.slice(lastAt + 1);
      if (!afterAt.includes(' ')) {
        setMentionQuery(afterAt);
        return;
      }
    }
    setMentionQuery(null);
  }

  const hasUploading = files.some((f) => f.uploading);

  function handleMentionSelect(user: { id: string; name: string }) {
    const lastAt = value.lastIndexOf('@');
    if (lastAt >= 0) {
      setValue(value.slice(0, lastAt) + `@${user.name} `);
    }
    setMentionQuery(null);
    textareaRef.current?.focus();
  }

  return (
    <form onSubmit={handleSubmit} className="relative border-t border-zinc-800 p-4">
      {/* 멘션 자동완성 */}
      {mentionQuery !== null && classId && (
        <MentionPopup
          query={mentionQuery}
          classId={classId}
          onSelect={handleMentionSelect}
          onClose={() => setMentionQuery(null)}
        />
      )}

      {/* 파일 미리보기 */}
      {files.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {files.map((pf, i) => (
            <div key={pf.file.name + pf.file.size} className="flex items-center gap-1 rounded bg-zinc-800 px-2 py-1 text-xs">
              <span className={`truncate max-w-[150px] ${pf.error ? 'text-red-400' : 'text-zinc-300'}`}>
                {pf.file.name}
              </span>
              {pf.uploading && <span className="text-zinc-500">...</span>}
              {pf.error && <span className="text-red-400">!</span>}
              <button type="button" onClick={() => removeFile(i)} className="text-zinc-500 hover:text-white">
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2 rounded-lg bg-zinc-800 px-3 py-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={disabled}
          className="rounded p-1 text-zinc-500 hover:text-zinc-300 disabled:opacity-30"
          title="파일 첨부"
        >
          <Paperclip size={18} />
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          onChange={handleFileSelect}
          className="hidden"
        />

        <textarea
          ref={textareaRef}
          aria-label="메시지 입력"
          role="textbox"
          value={value}
          onChange={(e) => { setValue(e.target.value); onTyping?.(); checkMention(e.target.value); }}
          onKeyDown={(e) => {
            // 한글 IME 조합 중에는 무시 (이중 입력 방지)
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              const form = e.currentTarget.closest('form');
              if (form) form.requestSubmit();
            }
          }}
          placeholder={disabled ? '채널을 선택하세요' : '메시지를 입력하세요... (Shift+Enter 줄바꿈)'}
          disabled={disabled || isSending}
          rows={Math.min(value.split('\n').length, 6)}
          className="flex-1 resize-none bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none disabled:cursor-not-allowed"
          style={{ minHeight: '20px', maxHeight: '144px' }}
        />
        <button
          type="submit"
          disabled={(!value.trim() && files.filter((f) => f.result).length === 0) || disabled || isSending || hasUploading}
          className="rounded p-1 text-zinc-500 hover:text-orange-400 disabled:cursor-not-allowed disabled:opacity-30"
        >
          <Send size={18} />
        </button>
      </div>
    </form>
  );
});
