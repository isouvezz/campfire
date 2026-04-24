import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="flex h-screen items-center justify-center bg-zinc-950 text-white">
      <div className="text-center space-y-4">
        <div className="text-6xl font-bold text-zinc-700">404</div>
        <h2 className="text-lg font-semibold">페이지를 찾을 수 없습니다</h2>
        <p className="text-sm text-zinc-400">요청하신 페이지가 존재하지 않습니다.</p>
        <Link
          href="/"
          className="inline-block rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium hover:bg-orange-500"
        >
          홈으로 돌아가기
        </Link>
      </div>
    </div>
  );
}
