'use client';

import { useState } from 'react';
import { signOut } from 'next-auth/react';

const CONFIRM_WORD = '탈퇴';

export function AccountDeleteFlow() {
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleDelete() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/v1/users/me', { method: 'DELETE' });
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        setError(json?.error?.message ?? '탈퇴 처리에 실패했습니다.');
        setBusy(false);
        return;
      }
      await signOut({ callbackUrl: '/login' });
    } catch {
      setError('서버에 연결할 수 없습니다.');
      setBusy(false);
    }
  }

  return (
    <div className="w-full max-w-sm space-y-4">
      <ul className="space-y-1 text-left text-sm text-zinc-300">
        <li>· 이메일·이름·프로필 등 개인정보가 삭제됩니다.</li>
        <li>· 작성한 메시지는 '탈퇴한 사용자'로 표시되며 복구할 수 없습니다.</li>
        <li>· 이 작업은 즉시 처리되며 되돌릴 수 없습니다.</li>
      </ul>
      <input
        value={confirmText}
        onChange={(e) => setConfirmText(e.target.value)}
        placeholder={`확인을 위해 "${CONFIRM_WORD}" 입력`}
        className="w-full rounded-lg border border-white/15 bg-white/5 px-3.5 py-2.5 text-base sm:text-sm text-white placeholder-white/40 focus:border-red-400/60 focus:outline-none focus:ring-1 focus:ring-red-400/40"
      />
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <button
        type="button"
        disabled={confirmText !== CONFIRM_WORD || busy}
        onClick={handleDelete}
        className="w-full rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? '처리 중…' : '회원 탈퇴'}
      </button>
    </div>
  );
}
