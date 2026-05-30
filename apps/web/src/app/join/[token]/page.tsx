'use client';
import { useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';

interface InviteInfo { classId: string; className: string; role: string }
const ROLE_LABEL: Record<string, string> = { INSTRUCTOR: '강사', ASSISTANT: '조교', MANAGER: '매니저', MENTOR: '멘토', STUDENT: '수강생' };

export default function JoinPage() {
  const router = useRouter();
  const { token } = useParams<{ token: string }>();
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [status, setStatus] = useState<'loading' | 'ok' | 'invalid'>('loading');
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(`/api/v1/invitations/${token}`).then(async (r) => {
      if (!r.ok) { setStatus('invalid'); return; }
      setInfo((await r.json()).data); setStatus('ok');
    }).catch(() => setStatus('invalid'));
    fetch('/api/v1/users/me').then((r) => setLoggedIn(r.ok)).catch(() => setLoggedIn(false));
  }, [token]);

  async function accept(payload?: { name: string; email: string; password: string }) {
    setBusy(true); setError('');
    try {
      const res = await fetch(`/api/v1/invitations/${token}/accept`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload ?? {}),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) { setError(json?.error?.message ?? '참여에 실패했습니다.'); setBusy(false); return; }
      router.push(`/c/${json.data.classId}/chat`);
    } catch { setError('서버에 연결할 수 없습니다.'); setBusy(false); }
  }

  if (status === 'loading') return <div className="flex min-h-screen items-center justify-center bg-[#1e1f22] text-zinc-400">불러오는 중…</div>;
  if (status === 'invalid') return <div className="flex min-h-screen items-center justify-center bg-[#1e1f22] px-4 text-center text-zinc-300">만료되었거나 유효하지 않은 초대 링크입니다.</div>;

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#1e1f22] px-4">
      <div className="w-full max-w-sm rounded-xl border border-[#202225] bg-[#2c2e35]/90 p-6 shadow-xl">
        <h1 className="text-lg font-bold text-white">{info!.className}</h1>
        <p className="mt-1 text-sm text-zinc-400"><span className="text-orange-400">{ROLE_LABEL[info!.role] ?? info!.role}</span>(으)로 초대되었습니다.</p>
        {error && <div role="alert" className="mt-4 rounded-lg bg-red-950/50 px-3 py-2 text-sm text-red-400">{error}</div>}
        {loggedIn === true ? (
          <button onClick={() => accept()} disabled={busy} className="mt-5 w-full rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-500 disabled:opacity-50">
            {busy ? '참여 중…' : '이 클래스에 참여'}
          </button>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); accept({ name, email, password }); }} className="mt-5 space-y-3">
            <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={30} placeholder="이름" className="w-full rounded-lg border border-zinc-700 bg-zinc-800/80 px-3 py-2 text-sm text-white placeholder-zinc-600" />
            <input value={email} onChange={(e) => setEmail(e.target.value)} required type="email" autoComplete="email" placeholder="이메일" className="w-full rounded-lg border border-zinc-700 bg-zinc-800/80 px-3 py-2 text-sm text-white placeholder-zinc-600" />
            <input value={password} onChange={(e) => setPassword(e.target.value)} required type="password" minLength={8} autoComplete="new-password" placeholder="비밀번호(8자 이상)" className="w-full rounded-lg border border-zinc-700 bg-zinc-800/80 px-3 py-2 text-sm text-white placeholder-zinc-600" />
            <button type="submit" disabled={busy} className="w-full rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-500 disabled:opacity-50">{busy ? '가입 중…' : '가입하고 참여'}</button>
            <a href={`/login?callbackUrl=${encodeURIComponent(`/join/${token}`)}`} className="block text-center text-xs text-zinc-500 hover:text-zinc-300">이미 계정이 있나요? 로그인 후 참여</a>
          </form>
        )}
      </div>
    </div>
  );
}
