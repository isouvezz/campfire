'use client';
import { useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { ROLE_LABELS, type ClassRole } from '@campfire/shared';
import { validateJoinForm, hasJoinFormErrors, JOIN_MESSAGES } from './join-validation';
import { SpaceBackground } from '../../_landing/SpaceBackground';
import { AuthHeader } from '../../_landing/AuthHeader';
import { hideSplash } from '@/lib/mobile-bridge';

interface InviteInfo { classId: string; className: string; role: string }

export default function JoinPage() {
  const router = useRouter();
  const { token } = useParams<{ token: string }>();
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [status, setStatus] = useState<'loading' | 'ok' | 'invalid'>('loading');
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState(''); const [submitted, setSubmitted] = useState(false);
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);

  // 네이티브 스플래시 내리기 — 이 화면엔 AppShell이 없어 hide가 안 불림(웹/데스크톱 no-op).
  useEffect(() => { void hideSplash(); }, []);

  useEffect(() => {
    fetch(`/api/v1/invitations/${token}`).then(async (r) => {
      if (!r.ok) { setStatus('invalid'); return; }
      setInfo((await r.json()).data); setStatus('ok');
    }).catch(() => setStatus('invalid'));
    fetch('/api/v1/users/me').then((r) => setLoggedIn(r.ok)).catch(() => setLoggedIn(false));
  }, [token]);

  async function accept(payload?: { name: string; email: string; password: string; termsAgreed: boolean }) {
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

  const errors = validateJoinForm({ name, email, password, passwordConfirm });
  const fieldCls = (invalid: boolean) =>
    `w-full rounded-lg border ${invalid ? 'border-red-500/70' : 'border-white/15'} bg-white/5 px-3 py-2 text-base sm:text-sm text-white placeholder-white/40 focus:border-orange-400/60 focus:outline-none focus:ring-1 focus:ring-orange-400/40`;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (hasJoinFormErrors(errors)) return;
    accept({ name, email, password, termsAgreed: true });
  }

  if (status === 'loading') return <SpaceBackground className="flex min-h-[100dvh] items-center justify-center text-white/70">불러오는 중…</SpaceBackground>;
  if (status === 'invalid') return (
    <SpaceBackground className="flex min-h-[100dvh] flex-col text-white">
      <AuthHeader />
      <main className="relative z-10 flex flex-1 items-center justify-center px-4 text-center text-white/80">
        만료되었거나 유효하지 않은 초대 링크입니다.
      </main>
    </SpaceBackground>
  );

  return (
    <SpaceBackground className="flex min-h-[100dvh] flex-col text-white">
      <AuthHeader />
      <main className="relative z-10 flex flex-1 items-center justify-center px-4">
      <div className="relative z-10 w-full max-w-sm rounded-2xl border border-white/10 bg-white/5 p-6 shadow-2xl backdrop-blur-md">
        <h1 className="text-lg font-bold text-white">{info!.className}</h1>
        <p className="mt-1 text-sm text-zinc-300"><span className="text-orange-300">{ROLE_LABELS[info!.role as ClassRole] ?? info!.role}</span>(으)로 초대되었습니다.</p>
        {error && <div role="alert" className="mt-4 rounded-lg border border-red-500/30 bg-red-500/15 px-3 py-2 text-sm text-red-300">{error}</div>}
        {loggedIn === true ? (
          <button onClick={() => accept()} disabled={busy} className="mt-5 w-full rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-500 disabled:opacity-50">
            {busy ? '참여 중…' : '이 클래스에 참여'}
          </button>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-3">
            <div>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="이름" className={fieldCls(submitted && !!errors.name)} />
              {submitted && errors.name && <p className="mt-1 text-xs text-red-300">{errors.name}</p>}
            </div>
            <div>
              <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" placeholder="이메일" className={fieldCls(submitted && !!errors.email)} />
              {submitted && errors.email && <p className="mt-1 text-xs text-red-300">{errors.email}</p>}
            </div>
            <div>
              <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete="new-password" placeholder="비밀번호 (8자 이상)" className={fieldCls((submitted || password.length > 0) && !!errors.password)} />
              {(submitted || password.length > 0) && errors.password && <p className="mt-1 text-xs text-red-300">{errors.password}</p>}
            </div>
            <div>
              <input value={passwordConfirm} onChange={(e) => setPasswordConfirm(e.target.value)} type="password" autoComplete="new-password" placeholder="비밀번호 확인" className={fieldCls(passwordConfirm.length > 0 && !!errors.passwordConfirm)} />
              {passwordConfirm.length > 0 && (
                errors.passwordConfirm
                  ? <p className="mt-1 text-xs text-red-300">{JOIN_MESSAGES.passwordMismatch}</p>
                  : <p className="mt-1 text-xs text-emerald-300">{JOIN_MESSAGES.passwordMatch}</p>
              )}
            </div>
            <label className="flex items-start gap-2 text-xs text-zinc-400">
              <input type="checkbox" checked={termsAgreed} onChange={(e) => setTermsAgreed(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 rounded border-white/20 bg-white/10 accent-orange-500" />
              <span>
                <a href="https://likelion.notion.site/LIKELION-89ba1354b98d4825af14109aebdd3af9" target="_blank" rel="noreferrer" className="text-orange-300 hover:underline">이용약관</a>,{' '}
                <a href="https://likelion.notion.site/LIKELION-4d3c7ce22a724b3c99950e853dc7589b" target="_blank" rel="noreferrer" className="text-orange-300 hover:underline">개인정보처리방침</a>,{' '}
                <a href="/terms" target="_blank" rel="noreferrer" className="text-orange-300 hover:underline">커뮤니티 가이드라인</a>에 동의합니다
              </span>
            </label>
            <button type="submit" disabled={busy || !termsAgreed} className="w-full rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-500 disabled:opacity-50">{busy ? '가입 중…' : '가입하고 참여'}</button>
            <a href={`/login?callbackUrl=${encodeURIComponent(`/join/${token}`)}`} className="block text-center text-xs text-zinc-400 hover:text-white">이미 계정이 있나요? 로그인 후 참여</a>
          </form>
        )}
      </div>
      </main>
    </SpaceBackground>
  );
}
