import Link from 'next/link';

/** login·join 등 인증 화면 상단 헤더 — 랜딩과 동일하게 좌측 likelion 로고 + 우측 홈 버튼. */
export function AuthHeader() {
  return (
    <header className="relative z-10 flex items-center justify-between px-6 pb-5 pt-[calc(env(safe-area-inset-top,0px)+1.25rem)] sm:px-10">
      <Link href="/" aria-label="멋쟁이사자처럼 홈">
        <img src="/likelion_kor_logo_renew.svg" alt="멋쟁이사자처럼" className="h-4 w-auto" />
      </Link>
      <Link
        href="/"
        className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-white/10"
      >
        홈으로
      </Link>
    </header>
  );
}
