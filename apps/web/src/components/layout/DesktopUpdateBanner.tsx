'use client';

import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { isDesktop, onDesktopUpdateDownloaded, restartDesktopToUpdate, getDesktopAppVersion } from '@/lib/desktop-bridge';

/**
 * 데스크톱 자동업데이트 배너 — electron-updater가 새 버전을 백그라운드로 다운로드 완료하면 표시.
 * "지금 재시작하여 설치" 클릭 시 즉시 적용(무시해도 다음 완전 종료 시 자동 설치).
 */
export function DesktopUpdateBanner() {
  const [newVersion, setNewVersion] = useState<string | null>(null);

  useEffect(() => {
    if (!isDesktop()) return;
    onDesktopUpdateDownloaded((v) => setNewVersion(v));
  }, []);

  if (!newVersion) return null;
  const current = getDesktopAppVersion();

  return (
    <div className="flex items-center justify-center gap-3 bg-orange-600 px-4 py-1.5 text-xs text-white">
      <span>
        새 버전 <b className="font-semibold">v{newVersion}</b>이 준비됐어요
        {current ? <span className="text-white/70"> · 현재 v{current}</span> : null}
      </span>
      <button
        onClick={() => restartDesktopToUpdate()}
        className="flex items-center gap-1.5 rounded-md bg-white/20 px-2.5 py-1 font-medium transition-colors hover:bg-white/30"
      >
        <RefreshCw size={12} />
        지금 재시작하여 설치
      </button>
    </div>
  );
}
