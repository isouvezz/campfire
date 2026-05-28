'use client';

import { useEffect } from 'react';
import { clientLog } from '@/lib/client-logger';

export default function GlobalErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[RootGlobalError]', error);
    clientLog.error('react', error.message || 'root render error', undefined, { stack: error.stack, digest: error.digest });
  }, [error]);

  return (
    <html lang="ko">
      <body style={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center', background: '#1e1f22', color: '#fff', fontFamily: 'sans-serif' }}>
        <div style={{ textAlign: 'center' }}>
          <h2>예상치 못한 오류</h2>
          <p style={{ color: '#a1a1aa', fontSize: 14 }}>{error.message || '알 수 없는 오류가 발생했습니다'}</p>
          <button onClick={reset} style={{ marginTop: 16, padding: '10px 20px', background: '#ea580c', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer' }}>
            다시 시도
          </button>
        </div>
      </body>
    </html>
  );
}
