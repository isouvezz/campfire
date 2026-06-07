import Link from 'next/link';

/** login·join 등 인증 화면 상단 헤더 — 랜딩과 동일하게 좌측 CAMPFIRE 워드마크 + 우측 홈 버튼. */
export function AuthHeader() {
  return (
    <header className="relative z-10 flex items-center justify-between px-6 pb-5 pt-[calc(env(safe-area-inset-top,0px)+1.25rem)] sm:px-10">
      <Link href="/" className="text-lg font-extrabold tracking-tight">CAMPFIRE</Link>
      <Link
        href="/"
        className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-white/10"
      >
        홈으로
      </Link>
    </header>
  );
}
