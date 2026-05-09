'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ERROR_ALERT_PROPS,
  LOGIN_API_ENDPOINT,
  LOGIN_REDIRECT_PATH,
  NETWORK_ERROR,
  buildLoginRequestInit,
  getInputAriaProps,
  getSubmitAriaProps,
  parseLoginErrorMessage,
  validateLoginInput,
} from './_lib';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  async function login(e: string, p: string) {
    setError('');
    setIsLoading(true);

    try {
      const res = await fetch(LOGIN_API_ENDPOINT, buildLoginRequestInit(e, p));

      if (!res.ok) {
        const json = await res.json().catch(() => null);
        setError(parseLoginErrorMessage(json));
        setIsLoading(false);
        return;
      }

      router.push(LOGIN_REDIRECT_PATH);
      router.refresh();
    } catch {
      setError(NETWORK_ERROR);
      setIsLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const validationError = validateLoginInput(email, password);
    if (validationError) {
      setError(validationError);
      return;
    }
    login(email, password);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#1e1f22] px-4">
      <div className="w-full max-w-sm animate-fade-in">
        {/* 로고 + 브랜딩 */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-orange-700 shadow-lg shadow-orange-600/20">
            <span className="text-3xl">🔥</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Campfire</h1>
          <p className="mt-1.5 text-sm text-zinc-500">멋쟁이사자처럼 교육 플랫폼</p>
        </div>

        {/* 로그인 카드 */}
        <div className="rounded-xl border border-[#202225] bg-[#2c2e35]/90 p-6 shadow-xl backdrop-blur-sm">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
                이메일
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                {...getInputAriaProps(!!error)}
                className="w-full rounded-lg border border-zinc-700/80 bg-zinc-800/80 px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 transition-colors focus:border-orange-500/60 focus:outline-none focus:ring-1 focus:ring-orange-500/40"
                placeholder="you@likelion.org"
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
                비밀번호
              </label>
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

            {/* 에러 메시지 */}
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
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:bg-orange-500 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-2 focus:ring-offset-zinc-900 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isLoading ? (
                <>
                  <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
                    <path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" className="opacity-75" />
                  </svg>
                  로그인 중...
                </>
              ) : '로그인'}
            </button>
          </form>
        </div>

        {/* 하단 정보 */}
        <p className="mt-6 text-center text-xs text-zinc-600">
          © 2026 멋쟁이사자처럼. All rights reserved.
        </p>
      </div>
    </div>
  );
}
