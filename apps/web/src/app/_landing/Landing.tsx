'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { isNativeMobile } from '@/lib/mobile-bridge';
import { DownloadButton } from './DownloadButton';
import LottieMark from './LottieMark';
import styles from './landing.module.css';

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

  // "앱 열기" — 데스크톱 OS면 설치된 Electron 앱을 campfire:// 딥링크로 띄우고,
  // 안 열리면(미설치) 1.5초 후 웹(/c)으로 폴백. 데스크톱 외(모바일/리눅스)는 기본 링크(/c)에 맡김.
  function handleOpenApp(e: React.MouseEvent) {
    const ua = navigator.userAgent;
    const isDesktopOS =
      /Win/.test(ua) || (/Mac/.test(ua) && !/iPhone|iPad|iPod/.test(ua) && (navigator.maxTouchPoints ?? 0) <= 1);
    if (!isDesktopOS) return; // 기본 <a href="/c"> 동작에 위임

    e.preventDefault();
    let settled = false;
    const goWeb = () => {
      if (settled) return;
      settled = true;
      window.location.href = '/c';
    };
    const onHide = () => {
      // 앱이 떠서 탭이 백그라운드로 가면 폴백 취소(앱이 열린 것으로 간주).
      if (document.hidden) { settled = true; clearTimeout(timer); }
    };
    const timer = setTimeout(goWeb, 1500);
    document.addEventListener('visibilitychange', onHide, { once: true });
    window.location.href = 'campfire://c';
  }

  return (
    <div className={`${styles['bg']} flex min-h-[100dvh] flex-col text-white`}>
      {/* 별 점(트윙클) */}
      <div className={styles['stars']} aria-hidden />
      {/* 별자리 연결선 */}
      <svg className={styles['constellation']} viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" aria-hidden>
        <g stroke="rgba(120,150,220,0.25)" strokeWidth="1" fill="none">
          <path d="M60 90 L220 160 L130 290 L60 90 M220 160 L380 100 M380 100 L490 200" />
          <path d="M800 70 L920 160 L830 280 L800 70 M920 160 L770 190" />
          <path d="M150 760 L300 700 L260 560 M300 700 L470 740" />
          <path d="M720 820 L850 720 L930 840 M850 720 L760 620" />
        </g>
        <g fill="rgba(150,180,240,0.8)">
          <circle cx="60" cy="90" r="3" /><circle cx="220" cy="160" r="3" /><circle cx="130" cy="290" r="2.5" />
          <circle cx="380" cy="100" r="2.5" /><circle cx="490" cy="200" r="2" />
          <circle cx="800" cy="70" r="3" /><circle cx="920" cy="160" r="3" /><circle cx="830" cy="280" r="2.5" /><circle cx="770" cy="190" r="2" />
          <circle cx="150" cy="760" r="2.5" /><circle cx="300" cy="700" r="3" /><circle cx="260" cy="560" r="2" /><circle cx="470" cy="740" r="2.5" />
          <circle cx="720" cy="820" r="2.5" /><circle cx="850" cy="720" r="3" /><circle cx="930" cy="840" r="2.5" /><circle cx="760" cy="620" r="2" />
        </g>
      </svg>

      {/* 헤더 */}
      <header className="relative z-10 flex items-center justify-between px-6 py-5 sm:px-10">
        <span className="text-lg font-extrabold tracking-tight">CAMPFIRE</span>
        {isLoggedIn ? (
          <Link
            href="/c"
            onClick={handleOpenApp}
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
      <main id="main-content" className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 text-center">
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
      <footer className="relative z-10 flex items-center justify-center gap-3 px-6 py-6 text-xs text-zinc-500">
        <span>© 멋쟁이사자처럼</span>
        <span aria-hidden>·</span>
        <Link href="/terms" className="transition-colors hover:text-zinc-300">이용약관</Link>
      </footer>
    </div>
  );
}
