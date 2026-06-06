'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  BRANDING_HEADER_CLASSNAME,
  BRAND_TAGLINE_CLASSNAME,
  BRAND_TITLE_CLASSNAME,
  CARD_OUTER_WRAPPER_CLASSNAME,
  ERROR_ALERT_CLASSNAME,
  ERROR_ALERT_PROPS,
  FORM_CLASSNAME,
  INPUT_CLASSNAME,
  LABEL_CLASSNAME,
  LOGIN_API_ENDPOINT,
  LOGIN_CARD_CLASSNAME,
  LOGO_BADGE_CLASSNAME,
  LOGO_EMOJI_CLASSNAME,
  NETWORK_ERROR,
  PAGE_CONTAINER_CLASSNAME,
  buildLoginRequestInit,
  getSubmitAriaProps,
  parseLoginErrorMessage,
  resolveSafeCallbackUrl,
  validateLoginInput,
} from './_lib';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [emailBlurred, setEmailBlurred] = useState(false);
  const [passwordBlurred, setPasswordBlurred] = useState(false);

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

      setIsLoading(false);
      // 로그인 전 접근하려던 경로(callbackUrl)로 복귀 — 없으면 기본 경로. 오픈 리다이렉트 방지 검증.
      const callbackUrl = resolveSafeCallbackUrl(new URLSearchParams(window.location.search).get('callbackUrl'));
      router.push(callbackUrl);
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
      setEmailBlurred(true);
      setPasswordBlurred(true);
      return;
    }
    login(email, password);
  }

  return (
    <div className={PAGE_CONTAINER_CLASSNAME}>
      <div className={CARD_OUTER_WRAPPER_CLASSNAME}>
        {/* 로고 + 브랜딩 */}
        <div className={BRANDING_HEADER_CLASSNAME}>
          <div className={LOGO_BADGE_CLASSNAME}>
            <span className={LOGO_EMOJI_CLASSNAME}>🔥</span>
          </div>
          <h1 className={BRAND_TITLE_CLASSNAME}>Campfire</h1>
          <p className={BRAND_TAGLINE_CLASSNAME}>멋쟁이사자처럼 교육 플랫폼</p>
        </div>

        {/* 로그인 카드 */}
        <div className={LOGIN_CARD_CLASSNAME}>
          <form onSubmit={handleSubmit} className={FORM_CLASSNAME}>
            <div>
              <label htmlFor="email" className={LABEL_CLASSNAME}>
                이메일
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => { setEmail(e.target.value); }}
                onBlur={() => setEmailBlurred(true)}
                required
                autoComplete="email"
                aria-invalid={emailBlurred && !!error}
                aria-describedby={emailBlurred && !!error ? 'login-error' : undefined}
                className={INPUT_CLASSNAME}
                placeholder="you@likelion.org"
              />
            </div>

            <div>
              <label htmlFor="password" className={LABEL_CLASSNAME}>
                비밀번호
              </label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => { setPassword(e.target.value); }}
                onBlur={() => setPasswordBlurred(true)}
                required
                autoComplete="current-password"
                aria-invalid={passwordBlurred && !!error}
                aria-describedby={passwordBlurred && !!error ? 'login-error' : undefined}
                className={INPUT_CLASSNAME}
                placeholder="••••••••"
              />
            </div>

            {/* 에러 메시지 */}
            {error && (
              <div {...ERROR_ALERT_PROPS} className={ERROR_ALERT_CLASSNAME}>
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
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:bg-orange-500 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-2 focus:ring-offset-modal disabled:cursor-not-allowed disabled:opacity-50"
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
        <p className="mt-6 text-center text-xs text-faint-foreground">
          © 2026 멋쟁이사자처럼. All rights reserved.
        </p>
      </div>
    </div>
  );
}
