'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Smartphone } from 'lucide-react';
import { isNativeMobile, hideSplash } from '@/lib/mobile-bridge';
import { DownloadButton } from './DownloadButton';
import LottieMark from './LottieMark';
import { SpaceBackground } from './SpaceBackground';

/** Electron 데스크톱 셸 여부 — preload가 window.campfireDesktop을 노출. */
function isDesktopShell(): boolean {
  return typeof window !== 'undefined' && !!(globalThis as { campfireDesktop?: unknown }).campfireDesktop;
}

/**
 * 루트 `/` 공개 랜딩(히어로 1뷰). 기능 소개·스크롤 없음.
 * 네이티브 앱(모바일 Capacitor / 데스크톱 Electron)은 랜딩 대신 앱(`/c`)으로 즉시 이동 —
 * 이미 설치된 구버전 앱이 루트를 로드해도 랜딩이 보이지 않게 하는 backward-compat 가드.
 * 단, 미로그인 상태에선 `/c`가 미들웨어에 의해 `/login`으로 튕기므로(랜딩→/c→/login 깜빡임),
 * 로그인된 경우에만 `/c`로 보낸다. 미로그인 네이티브 사용자는 랜딩(로그인 버튼 노출)에 머문다.
 */
export function Landing({ isLoggedIn }: { isLoggedIn: boolean }) {
  const router = useRouter();

  useEffect(() => {
    // 미로그인 네이티브는 랜딩에 머무르므로 여기서 스플래시를 내린다(검은 화면 방지). 로그인 네이티브는
    // 곧 /c로 이동해 AppShell이 내리지만, 중복 호출은 무해(idempotent)하므로 무조건 호출.
    void hideSplash();
    if (isLoggedIn && (isNativeMobile() || isDesktopShell())) router.replace('/c');
  }, [router, isLoggedIn]);

  // "앱 열기" — 데스크톱 OS면 설치된 Electron 앱을 campfire:// 딥링크로 띄움.
  // 브라우저는 다이얼로그의 '취소' 클릭을 JS에 알려주지 않으므로 자동 빠른 이동은 쓰지 않고
  // 휴리스틱: ① 앱 실행(탭 숨김) → 웹 이동 안 함 ② 다이얼로그 떴다(blur) 곧 닫히며 포커스
  // 복귀(<2.5s)+앱 미실행 = '취소'로 간주 → 그때만 웹(/c). 신호 없으면 랜딩에 머무름.
  function handleOpenApp(e: React.MouseEvent) {
    const ua = navigator.userAgent;
    const isDesktopOS =
      /Win/.test(ua) || (/Mac/.test(ua) && !/iPhone|iPad|iPod/.test(ua) && (navigator.maxTouchPoints ?? 0) <= 1);
    if (!isDesktopOS) return; // 기본 <a href="/c"> 동작에 위임

    e.preventDefault();
    let resolved = false;
    let blurAt = 0;
    const cleanup = () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVis);
    };
    const onBlur = () => { blurAt = Date.now(); };
    const onVis = () => { if (document.hidden && !resolved) { resolved = true; cleanup(); } };
    const onFocus = () => {
      if (!resolved && blurAt && Date.now() - blurAt < 2500 && !document.hidden) {
        resolved = true; cleanup(); window.location.href = '/c';
      }
    };
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVis);
    window.location.href = 'campfire://c';
  }

  return (
    <SpaceBackground className="flex min-h-[100dvh] flex-col text-white">
      {/* 헤더 — 노치/상태바 회피(safe-area-inset-top) */}
      <header className="relative z-10 flex items-center justify-between px-6 pb-5 pt-[calc(env(safe-area-inset-top,0px)+1.25rem)] sm:px-10">
        <img src="/likelion_kor_logo_renew.svg" alt="멋쟁이사자처럼" className="h-4 w-auto" />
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
          {/* 데스크톱: "… 플랫폼 - 함께 … 공간." 한 줄. 모바일: 하이픈·마침표 숨기고 줄바꿈. */}
          멋쟁이사자처럼 교육 플랫폼
          <span className="hidden sm:inline"> - </span>
          <br className="sm:hidden" />
          함께 모여 배우는 공간<span className="hidden sm:inline">.</span>
        </p>
        <div className="mt-9">
          <DownloadButton />
        </div>
        {/* 모바일 앱 — 출시 전(준비중). 비활성 뮤트 뱃지. */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <span title="출시 예정" className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-white/50">
            <Smartphone size={14} aria-hidden /> Android <span className="text-white/35">· 준비중</span>
          </span>
          <span title="출시 예정" className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-white/50">
            <Smartphone size={14} aria-hidden /> iOS <span className="text-white/35">· 준비중</span>
          </span>
        </div>
        <Link href="/c" className="mt-6 text-sm text-zinc-400 underline-offset-4 transition-colors hover:text-white hover:underline">
          브라우저에서 사용하기 →
        </Link>
      </main>

      {/* 푸터 — 하단 홈 인디케이터 회피(safe-area-inset-bottom) */}
      <footer className="relative z-10 flex items-center justify-center gap-3 px-6 pt-6 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] text-xs text-zinc-500">
        <span>© 멋쟁이사자처럼</span>
        <span aria-hidden>·</span>
        <Link href="/terms" className="transition-colors hover:text-zinc-300">이용약관</Link>
      </footer>
    </SpaceBackground>
  );
}
