'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { clientLog } from '@/lib/client-logger';
import { pushBreadcrumb } from '@/lib/client-log/breadcrumbs';
import { installConsoleCapture } from '@/lib/client-log/console-buffer';

// 전역 진단 수집기 — 루트에 1회 마운트. window 에러·promise rejection을 자동 포착하고
// 라우트 이동을 breadcrumb로 기록한다. console 캡처도 여기서 설치.
export function ClientDiagnostics() {
  const pathname = usePathname();

  useEffect(() => {
    installConsoleCapture();
  }, []);

  useEffect(() => {
    if (pathname) pushBreadcrumb({ type: 'navigation', label: pathname });
  }, [pathname]);

  useEffect(() => {
    function onError(e: ErrorEvent) {
      clientLog.error('runtime', e.message || 'Uncaught error', undefined, { stack: e.error?.stack });
    }
    function onRejection(e: PromiseRejectionEvent) {
      const reason: unknown = e.reason;
      const message = reason instanceof Error ? reason.message : String(reason);
      const stack = reason instanceof Error ? reason.stack : undefined;
      clientLog.error('promise', message || 'Unhandled rejection', undefined, { stack });
    }
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);

  return null;
}
