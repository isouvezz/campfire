'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { isNativeMobile } from '@/lib/mobile-bridge';
import { DownloadButton } from './DownloadButton';
import LottieMark from './LottieMark';

/** Electron 데스크톱 셸 여부 — preload가 window.campfireDesktop을 노출. */
function isDesktopShell(): boolean {
  return typeof window !== 'undefined' && !!(globalThis as { campfireDesktop?: unknown }).campfireDesktop;
}

/**
 * 루트 `/` 공개 랜딩(히어로 1뷰). 기능 소개·스크롤 없음.
 * 네이티브 앱(모바일 Capacitor / 데스크톱 Electron)은 랜딩 대신 앱(`/c`)으로 즉시 이동 —
 * 이미 설치된 구버전 앱이 루트를 로드해도 랜딩이 보이지 않게 하는 backward-compat 가드.
 */
export function Landing({ isLoggedIn }: { isLoggedIn: boolean }) {
  const router = useRouter();

  useEffect(() => {
    if (isNativeMobile() || isDesktopShell()) router.replace('/c');
  }, [router]);

  return (
    <div
      className="flex min-h-[100dvh] flex-col text-white"
      style={{
        background:
          'radial-gradient(125% 85% at 50% 108%, rgba(249,115,22,0.38) 0%, rgba(154,52,18,0.18) 32%, #17120d 68%)',
      }}
    >
      {/* 헤더 */}
      <header className="flex items-center justify-between px-6 py-5 sm:px-10">
        <span className="text-lg font-extrabold tracking-tight">CAMPFIRE</span>
        {isLoggedIn ? (
          <Link
            href="/c"
            className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-white/10"
          >
            앱 열기
          </Link>
        ) : (
          <Link
            href="/login"
            className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-white/10"
          >
            로그인
          </Link>
        )}
      </header>

      {/* 히어로 */}
      <main id="main-content" className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <div className="mb-3 flex items-center justify-center">
          <LottieMark />
        </div>
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-6xl">CAMPFIRE</h1>
        <p className="mt-4 max-w-md text-base text-zinc-300 sm:text-lg">
          멋쟁이사자처럼 교육 플랫폼 — 함께 모여 배우는 공간.
        </p>
        <div className="mt-9">
          <DownloadButton />
        </div>
        <Link href="/c" className="mt-6 text-sm text-zinc-400 underline-offset-4 transition-colors hover:text-white hover:underline">
          브라우저에서 사용하기 →
        </Link>
      </main>

      {/* 푸터 */}
      <footer className="flex items-center justify-center gap-3 px-6 py-6 text-xs text-zinc-500">
        <span>© 멋쟁이사자처럼</span>
        <span aria-hidden>·</span>
        <Link href="/terms" className="transition-colors hover:text-zinc-300">이용약관</Link>
      </footer>
    </div>
  );
}
