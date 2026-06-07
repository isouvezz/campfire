'use client';

import { useEffect } from 'react';
import { clientLog } from '@/lib/client-logger';

export default function ChatError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[ChatError]', error);
    clientLog.error('react', error.message || 'render error', undefined, { stack: error.stack, digest: error.digest });
  }, [error]);

  return (
    <div className="flex h-screen items-center justify-center bg-code-bg text-foreground-strong">
      <div className="animate-fade-in text-center space-y-5 max-w-sm px-4">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50 border border-red-200 dark:bg-red-950/50 dark:border-red-900/50">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-red-600 dark:text-red-400">
            <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
            <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
        </div>
        <h2 className="text-lg font-semibold">문제가 발생했습니다</h2>
        <p className="text-sm text-subtle-foreground">{error.message || '알 수 없는 오류가 발생했습니다'}</p>
        <div className="flex justify-center gap-3">
          <button
            onClick={reset}
            className="rounded-lg bg-orange-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-orange-500"
          >
            다시 시도
          </button>
          <button
            onClick={() => window.location.href = '/c'}
            className="rounded-lg border border-control px-5 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-hover hover:text-foreground-strong"
          >
            홈으로
          </button>
        </div>
      </div>
    </div>
  );
}
