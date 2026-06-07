'use client';

import { useEffect } from 'react';
import { clientLog } from '@/lib/client-logger';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[GlobalError]', error);
    clientLog.error('react', error.message || 'render error', undefined, { stack: error.stack, digest: error.digest });
  }, [error]);

  return (
    <div className="flex h-screen items-center justify-center bg-code-bg text-foreground-strong">
      <div className="animate-fade-in text-center space-y-5 max-w-sm px-4">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50 border border-red-200 dark:bg-red-950/50 dark:border-red-900/50">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-red-600 dark:text-red-400">
            <circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" />
          </svg>
        </div>
        <h2 className="text-lg font-semibold">예상치 못한 오류</h2>
        <p className="text-sm text-subtle-foreground">{error.message || '알 수 없는 오류가 발생했습니다'}</p>
        <button
          onClick={reset}
          className="rounded-lg bg-orange-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-orange-500"
        >
          다시 시도
        </button>
      </div>
    </div>
  );
}
