'use client';

export default function ChatError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="flex h-screen items-center justify-center bg-zinc-950 text-white">
      <div className="text-center space-y-4">
        <div className="text-4xl">⚠️</div>
        <h2 className="text-lg font-semibold">문제가 발생했습니다</h2>
        <p className="text-sm text-zinc-400">{error.message || '알 수 없는 오류가 발생했습니다'}</p>
        <button
          onClick={reset}
          className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium hover:bg-orange-500"
        >
          다시 시도
        </button>
      </div>
    </div>
  );
}
