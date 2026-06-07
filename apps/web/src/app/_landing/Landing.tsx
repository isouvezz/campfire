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

// 시드 기반 결정적 PRNG(mulberry32) — 서버/클라 동일 별 배치(하이드레이션 일치).
function mulberry32(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 불규칙하게 흩뿌려진 별 — 그리드 타일 반복 없이 랜덤 좌표. 한 번만 생성.
const STARS = (() => {
  const rand = mulberry32(20260608);
  return Array.from({ length: 54 }, (_, id) => {
    const hue = rand();
    const rgb = hue < 0.72 ? '190,205,240' : hue < 0.87 ? '255,200,140' : '200,160,255';
    return {
      id,
      left: rand() * 100,
      top: rand() * 100,
      size: rand() < 0.25 ? 2 : 1.3,
      color: `rgba(${rgb}, ${(0.4 + rand() * 0.5).toFixed(2)})`,
    };
  });
})();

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
    <div className={`${styles['bg']} flex min-h-[100dvh] flex-col text-white`}>
      {/* 불규칙 랜덤 별(트윙클) — 그리드 패턴 없음 */}
      <div className={styles['stars']} aria-hidden>
        {STARS.map((s) => (
          <span
            key={s.id}
            className={styles['star']}
            style={{ left: `${s.left}%`, top: `${s.top}%`, width: s.size, height: s.size, background: s.color }}
          />
        ))}
      </div>
      {/* 별자리 연결선 — 위쪽 2개만 아래로(translate Y) 내려 와이드 화면에서 잘 보이게. 아래 2개는 운영 그대로. */}
      <svg className={styles['constellation']} viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" aria-hidden>
        <g stroke="rgba(120,150,220,0.25)" strokeWidth="1" fill="rgba(150,180,240,0.8)">
          {/* 좌상단 — 아래로 */}
          <g transform="translate(0, 110)">
            <path fill="none" d="M60 90 L220 160 L130 290 L60 90 M220 160 L380 100 M380 100 L490 200" />
            <circle cx="60" cy="90" r="3" /><circle cx="220" cy="160" r="3" /><circle cx="130" cy="290" r="2.5" /><circle cx="380" cy="100" r="2.5" /><circle cx="490" cy="200" r="2" />
          </g>
          {/* 우상단 — 아래로 */}
          <g transform="translate(0, 110)">
            <path fill="none" d="M800 70 L920 160 L830 280 L800 70 M920 160 L770 190" />
            <circle cx="800" cy="70" r="3" /><circle cx="920" cy="160" r="3" /><circle cx="830" cy="280" r="2.5" /><circle cx="770" cy="190" r="2" />
          </g>
          {/* 좌하단 — 운영 그대로 */}
          <g>
            <path fill="none" d="M150 760 L300 700 L260 560 M300 700 L470 740" />
            <circle cx="150" cy="760" r="2.5" /><circle cx="300" cy="700" r="3" /><circle cx="260" cy="560" r="2" /><circle cx="470" cy="740" r="2.5" />
          </g>
          {/* 우하단 — 운영 그대로 */}
          <g>
            <path fill="none" d="M720 820 L850 720 L930 840 M850 720 L760 620" />
            <circle cx="720" cy="820" r="2.5" /><circle cx="850" cy="720" r="3" /><circle cx="930" cy="840" r="2.5" /><circle cx="760" cy="620" r="2" />
          </g>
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
