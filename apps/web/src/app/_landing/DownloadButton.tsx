'use client';

import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import {
  DOWNLOAD_LABELS,
  DOWNLOAD_TARGETS,
  detectOS,
  downloadHref,
  primaryTarget,
  type DownloadOS,
} from '@/lib/desktop-download';

const SECONDARY_LINK = 'underline-offset-2 hover:text-zinc-200 hover:underline';

/** OS 자동 감지 데스크톱 다운로드(랜딩). 모바일은 미노출(null), mac/win은 단일 주 버튼 + 보조 링크,
 *  감지 불가(Linux 등)는 미끼성 기본 다운로드 대신 플랫폼 선택 링크만 노출. OS 로직은 lib/desktop-download. */
export function DownloadButton() {
  // SSR/CSR 첫 렌더 일치 위해 'other'로 시작 → 마운트 후 OS 보정(effect 갱신, mismatch 없음).
  const [os, setOs] = useState<DownloadOS>('other');
  useEffect(() => { setOs(detectOS()); }, []);

  if (os === 'mobile') return null; // 모바일 — 데스크톱 다운로드 숨김

  const primary = primaryTarget(os);

  if (!primary) {
    return (
      <div className="flex flex-col items-center gap-1.5">
        <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">데스크톱 앱</span>
        <div className="flex items-center gap-2 text-sm text-zinc-300">
          {DOWNLOAD_TARGETS.map((t, i) => (
            <span key={t} className="flex items-center gap-2">
              {i > 0 && <span aria-hidden className="text-zinc-600">·</span>}
              <a href={downloadHref(t)} className={SECONDARY_LINK}>{DOWNLOAD_LABELS[t]}</a>
            </span>
          ))}
        </div>
      </div>
    );
  }

  const primaryLabel = os === 'windows' ? 'Windows용 다운로드' : 'macOS용 다운로드';
  const others = DOWNLOAD_TARGETS.filter((t) => t !== primary);

  return (
    <div className="flex flex-col items-center gap-2">
      <a
        href={downloadHref(primary)}
        className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-7 py-3.5 text-base font-semibold text-white shadow-sm transition-colors hover:bg-orange-500"
      >
        <Download size={18} />
        {primaryLabel}
      </a>
      <div className="flex items-center gap-2 text-xs text-zinc-400">
        {others.map((t, i) => (
          <span key={t} className="flex items-center gap-2">
            {i > 0 && <span aria-hidden>·</span>}
            <a href={downloadHref(t)} className={SECONDARY_LINK}>{DOWNLOAD_LABELS[t]}</a>
          </span>
        ))}
      </div>
    </div>
  );
}
