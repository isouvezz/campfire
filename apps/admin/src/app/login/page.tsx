'use client';

import { useState } from 'react';
import {
  ERROR_ALERT_PROPS,
  LOGIN_API_ENDPOINT,
  LOGIN_REDIRECT_PATH,
  NETWORK_ERROR,
  buildLoginRequestInit,
  getInputAriaProps,
  getSubmitAriaProps,
  parseAdminLoginErrorMessage,
  validateLoginInput,
} from './_lib';

export default function AdminLoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const validationError = validateLoginInput(email, password);
    if (validationError) {
      setError(validationError);
      return;
    }
    setIsLoading(true);
    setError('');

    try {
      const res = await fetch(LOGIN_API_ENDPOINT, buildLoginRequestInit(email, password));

      if (res.ok) {
        window.location.href = LOGIN_REDIRECT_PATH;
      } else {
        const data = await res.json().catch(() => null);
        setError(parseAdminLoginErrorMessage(data));
        setIsLoading(false);
      }
    } catch {
      setError(NETWORK_ERROR);
      setIsLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#1e1f22] px-4">
      <div className="w-full max-w-sm animate-fade-in">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-orange-700 shadow-lg shadow-orange-600/20">
            <span className="text-3xl">🔧</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Campfire Admin</h1>
          <p className="mt-1.5 text-sm text-zinc-500">관리자 전용 로그인</p>
        </div>

        <div className="rounded-xl border border-[#202225] bg-[#2c2e35]/90 p-6 shadow-xl backdrop-blur-sm">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">이메일</label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                {...getInputAriaProps(!!error)}
                className="w-full rounded-lg border border-zinc-700/80 bg-zinc-800/80 px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 transition-colors focus:border-orange-500/60 focus:outline-none focus:ring-1 focus:ring-orange-500/40"
                placeholder="admin@likelion.org"
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">비밀번호</label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                {...getInputAriaProps(!!error)}
                className="w-full rounded-lg border border-zinc-700/80 bg-zinc-800/80 px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 transition-colors focus:border-orange-500/60 focus:outline-none focus:ring-1 focus:ring-orange-500/40"
                placeholder="••••••••"
              />
            </div>

            {error && (
              <div {...ERROR_ALERT_PROPS} className="flex items-center gap-2 rounded-lg bg-red-950/50 px-3 py-2.5 text-sm text-red-400">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0" aria-hidden="true">
                  <circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" />
                </svg>
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading}
              {...getSubmitAriaProps(isLoading)}
              className="w-full rounded-lg bg-orange-600 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-orange-500 disabled:opacity-50"
            >
              {isLoading ? (
                <span className="flex items-center justify-center gap-2">
                  <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
                    <path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" className="opacity-75" />
                  </svg>
                  로그인 중...
                </span>
              ) : '관리자 로그인'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
