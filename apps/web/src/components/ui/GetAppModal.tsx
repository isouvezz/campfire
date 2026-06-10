'use client';

import { useEffect, useMemo, useState } from 'react';
import { Monitor, Smartphone, MonitorSmartphone, Download, X } from 'lucide-react';
import {
  DOWNLOAD_LABELS,
  DOWNLOAD_TARGETS,
  detectOS,
  downloadHref,
  primaryTarget,
  type DownloadTarget,
} from '@/lib/desktop-download';

interface GetAppModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * "캠프파이어 앱 받기" 모달 — 프로필 팝업에서 진입.
 * 데스크톱: OS 자동감지 + 주 다운로드 버튼 + 다른 OS 버전. 모바일: 출시 전이라 "준비 중".
 * (모바일 출시 시 준비중 카드를 QR + 스토어 안내로 교체.)
 */
export function GetAppModal({ isOpen, onClose }: GetAppModalProps) {
  const [showAll, setShowAll] = useState(false);
  // OS 감지는 클라이언트에서만 — SSR 'other'로 시작 후 마운트 시 보정(mismatch 없음).
  const [os, setOs] = useState<ReturnType<typeof detectOS>>('other');
  useEffect(() => { setOs(detectOS()); }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const primary = useMemo(() => primaryTarget(os), [os]);
  const detectLabel = os === 'windows' ? 'Windows 감지됨' : os === 'mac' ? 'macOS 감지됨' : '버전을 선택하세요';
  const primaryLabel = os === 'windows' ? 'Windows용 다운로드' : 'macOS용 다운로드';
  const others = useMemo<DownloadTarget[]>(() => DOWNLOAD_TARGETS.filter((t) => t !== primary), [primary]);

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-[100] bg-black/60 animate-fade-in" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="캠프파이어 앱 받기"
        className="fixed left-1/2 top-1/2 z-[100] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 animate-fade-in overflow-hidden rounded-xl border border-border-strong bg-surface shadow-2xl"
      >
        {/* 헤더 */}
        <div className="flex items-start justify-between gap-3 px-6 pt-5 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-orange-500/15 text-orange-600 dark:text-orange-400">
              <MonitorSmartphone size={18} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-foreground-strong">캠프파이어 앱 받기</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">어디서든 알림을 놓치지 말고 받아보세요</p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-muted-foreground hover:bg-hover hover:text-foreground-strong" aria-label="닫기">
            <X size={18} />
          </button>
        </div>

        {/* 카드 2개 */}
        <div className="grid gap-3 px-6 sm:grid-cols-2">
          {/* 데스크톱 */}
          <div className="flex flex-col items-center rounded-xl border border-border-strong bg-surface-panel px-4 py-5 text-center">
            <Monitor size={26} className="text-foreground-strong" />
            <div className="mt-2 text-sm font-semibold text-foreground-strong">데스크톱 앱</div>
            <div className="mt-0.5 text-xs text-muted-foreground">{detectLabel}</div>

            {primary ? (
              <>
                <a
                  href={downloadHref(primary)}
                  className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-orange-500"
                >
                  <Download size={15} />
                  {primaryLabel}
                </a>
                {showAll ? (
                  <div className="mt-3 flex flex-col gap-1.5">
                    {others.map((t) => (
                      <a key={t} href={downloadHref(t)} className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground-strong hover:underline">
                        {DOWNLOAD_LABELS[t]}
                      </a>
                    ))}
                  </div>
                ) : (
                  <button onClick={() => setShowAll(true)} className="mt-3 text-xs text-muted-foreground underline-offset-2 hover:text-foreground-strong hover:underline">
                    다른 OS 버전 보기
                  </button>
                )}
              </>
            ) : (
              // OS 미감지(모바일/Linux 등) — 주 버전 없이 전체 목록
              <div className="mt-4 flex w-full flex-col gap-2">
                {DOWNLOAD_TARGETS.map((t) => (
                  <a key={t} href={downloadHref(t)} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-strong px-3 py-2 text-xs font-medium text-foreground-strong transition-colors hover:bg-hover">
                    <Download size={13} />
                    {DOWNLOAD_LABELS[t]}
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* 모바일 — 출시 전: 준비 중 */}
          <div className="flex flex-col items-center justify-center rounded-xl border border-border-strong bg-surface-panel px-4 py-5 text-center">
            <Smartphone size={26} className="text-subtle-foreground" />
            <div className="mt-2 text-sm font-semibold text-foreground-strong">모바일 앱</div>
            <span className="mt-3 inline-flex items-center rounded-full border border-border-strong bg-hover px-3 py-1 text-xs font-medium text-muted-foreground">
              준비 중
            </span>
            <div className="mt-2 text-[11px] text-subtle-foreground">iOS · Android 출시 예정</div>
          </div>
        </div>

        {/* 푸터 */}
        <p className="mt-4 border-t border-border-strong px-6 py-3.5 text-center text-xs text-subtle-foreground">
          웹에서 쓰던 워크스페이스 그대로, 같은 계정으로 로그인하면 돼요
        </p>
      </div>
    </>
  );
}
