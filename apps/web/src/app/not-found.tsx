import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="flex h-screen items-center justify-center bg-[#1e1f22] text-white">
      <div className="animate-fade-in text-center space-y-5">
        <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-2xl bg-[#2c2e35] border border-[#202225]">
          <span className="text-4xl">🔥</span>
        </div>
        <div className="text-5xl font-bold text-zinc-700">404</div>
        <h2 className="text-lg font-semibold">페이지를 찾을 수 없습니다</h2>
        <p className="text-sm text-zinc-500">요청하신 페이지가 존재하지 않습니다.</p>
        <Link
          href="/"
          className="inline-block rounded-lg bg-orange-600 px-5 py-2.5 text-sm font-medium transition-colors hover:bg-orange-500"
        >
          홈으로 돌아가기
        </Link>
      </div>
    </div>
  );
}
