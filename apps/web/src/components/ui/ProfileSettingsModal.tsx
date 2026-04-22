'use client';

import { useEffect, useState } from 'react';
import { X, Check } from 'lucide-react';
import { Avatar } from './Avatar';
import { useToast } from './Toast';

interface ProfileSettingsModalProps {
  userId: string;
  userName: string;
  userEmail: string;
  userRole: string;
  isOpen: boolean;
  onClose: () => void;
  onUpdateName: (newName: string) => void;
}

export function ProfileSettingsModal({
  userId,
  userName,
  userEmail,
  userRole,
  isOpen,
  onClose,
  onUpdateName,
}: ProfileSettingsModalProps) {
  const [name, setName] = useState(userName);
  const [isSaving, setIsSaving] = useState(false);
  const { toast } = useToast();

  // userName이 바뀌면 input 값도 갱신
  useEffect(() => { setName(userName); }, [userName]);

  if (!isOpen) return null;

  async function handleSave() {
    const trimmed = name.trim();
    if (!trimmed || trimmed === userName) {
      onClose();
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch('/api/v1/users/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      if (res.ok) {
        onUpdateName(trimmed);
        toast('프로필이 업데이트되었습니다', 'success');
        onClose();
      } else {
        const err = await res.json() as { error?: { message?: string } };
        toast(err.error?.message ?? '저장 실패', 'error');
      }
    } catch {
      toast('네트워크 오류', 'error');
    }
    setIsSaving(false);
  }

  return (
    <>
      <div className="fixed inset-0 z-[100] bg-black/60" onClick={onClose} />
      <div className="fixed left-1/2 top-1/2 z-[100] w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
        {/* 헤더 */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-6 py-4">
          <h2 className="text-lg font-semibold text-white">프로필 설정</h2>
          <button onClick={onClose} className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white">
            <X size={18} />
          </button>
        </div>

        {/* 프로필 미리보기 */}
        <div className="flex flex-col items-center gap-3 px-6 py-6">
          <Avatar userId={userId} name={name || userName} size="lg" />
          <div className="text-center">
            <div className="text-lg font-medium text-white">{name || userName}</div>
            <div className="text-sm text-zinc-500">{userEmail}</div>
          </div>
        </div>

        {/* 설정 폼 */}
        <div className="space-y-4 border-t border-zinc-800 px-6 py-4">
          <div>
            <label htmlFor="profile-name" className="mb-1 block text-sm font-medium text-zinc-300">
              표시 이름
            </label>
            <input
              id="profile-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-white focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500"
              maxLength={30}
            />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-zinc-300">역할</label>
            <div className="rounded-md border border-zinc-700 bg-zinc-800/50 px-3 py-2 text-sm text-zinc-400">
              {userRole === 'ADMIN' ? '관리자' : userRole === 'INSTRUCTOR' ? '강사' : userRole === 'TA' ? '조교' : '수강생'}
            </div>
          </div>
        </div>

        {/* 버튼 */}
        <div className="flex justify-end gap-2 border-t border-zinc-800 px-6 py-4">
          <button
            onClick={onClose}
            className="rounded-md bg-zinc-800 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-700"
          >
            취소
          </button>
          <button
            onClick={handleSave}
            disabled={isSaving || !name.trim()}
            className="flex items-center gap-1.5 rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-50"
          >
            <Check size={14} />
            <span>{isSaving ? '저장 중...' : '저장'}</span>
          </button>
        </div>
      </div>
    </>
  );
}
