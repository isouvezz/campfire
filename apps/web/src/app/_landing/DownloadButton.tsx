'use client';

import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';

type OS = 'mac' | 'windows' | 'mobile' | 'other';

const LABELS: Record<string, string> = {
  'mac-arm64': 'Apple Silicon Mac',
  'mac-intel': 'Intel Mac',
  windows: 'Windows',
};

const SECONDARY_LINK = 'underline-offset-2 hover:text-zinc-200 hover:underline';

function detectOS(): OS {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent;
  // 모바일(안드로이드/iOS/iPadOS 데스크톱모드 포함) — 데스크톱 다운로드 비노출.
  if (/Android/i.test(ua) || /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1)) return 'mobile';
  if (/Win/.test(ua)) return 'windows';
  if (/Mac/.test(ua)) return 'mac';
  return 'other'; // Linux·기타 — 데스크톱 설치 대상 모호
}

/** OS 자동 감지 데스크톱 다운로드. 모바일은 미노출(null), mac/win은 단일 주 버튼 + 보조 링크,
 *  감지 불가(Linux 등)는 미끼성 기본 다운로드 대신 플랫폼 선택 링크만 노출. */
export function DownloadButton() {
  // SSR/CSR 첫 렌더 일치 위해 'other'로 시작 → 마운트 후 OS 보정(effect 갱신, mismatch 없음).
  const [os, setOs] = useState<OS>('other');
  useEffect(() => { setOs(detectOS()); }, []);

  if (os === 'mobile') return null; // 모바일 — 데스크톱 다운로드 숨김

  if (os === 'other') {
    return (
      <div className="flex flex-col items-center gap-1.5">
        <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">데스크톱 앱</span>
        <div className="flex items-center gap-2 text-sm text-zinc-300">
          {(['mac-arm64', 'mac-intel', 'windows'] as const).map((t, i) => (
            <span key={t} className="flex items-center gap-2">
              {i > 0 && <span aria-hidden className="text-zinc-600">·</span>}
              <a href={`/api/download/${t}`} className={SECONDARY_LINK}>{LABELS[t]}</a>
            </span>
          ))}
        </div>
      </div>
    );
  }

  const primary = os === 'windows' ? 'windows' : 'mac-arm64';
  const primaryLabel = os === 'windows' ? 'Windows용 다운로드' : 'macOS용 다운로드';
  const others = (['mac-arm64', 'mac-intel', 'windows'] as const).filter((t) => t !== primary);

  return (
    <div className="flex flex-col items-center gap-2">
      <a
        href={`/api/download/${primary}`}
        className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-7 py-3.5 text-base font-semibold text-white shadow-sm transition-colors hover:bg-orange-500"
      >
        <Download size={18} />
        {primaryLabel}
      </a>
      <div className="flex items-center gap-2 text-xs text-zinc-400">
        {others.map((t, i) => (
          <span key={t} className="flex items-center gap-2">
            {i > 0 && <span aria-hidden>·</span>}
            <a href={`/api/download/${t}`} className={SECONDARY_LINK}>{LABELS[t]}</a>
          </span>
        ))}
      </div>
    </div>
  );
}
