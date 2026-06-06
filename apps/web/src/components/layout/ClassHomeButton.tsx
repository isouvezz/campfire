'use client';
import { House } from 'lucide-react';

interface ClassHomeButtonProps {
  /** 클래스 홈페이지 URL. null이면 미렌더. */
  url: string | null;
  /** branding fetch 완료 여부. false면 깜빡임 방지를 위해 미렌더. */
  loaded: boolean;
}

/**
 * 사이드바 클래스 셀렉트 우측 집 아이콘 버튼.
 *
 * - 클래스에 홈페이지 URL이 지정된 경우에만 노출. 미지정이면 미렌더.
 * - 클릭 시 URL을 새 창으로 연다(noopener,noreferrer).
 * - h-12로 셀렉트와 동일 높이, w-12 정사각형.
 */
export function ClassHomeButton({ url, loaded }: ClassHomeButtonProps) {
  if (!loaded || !url) return null;
  return (
    <button
      type="button"
      onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}
      className="flex h-12 w-12 shrink-0 items-center justify-center border-b border-border-strong dark:border-surface-panel text-muted-foreground transition-colors hover:bg-foreground-strong/[0.04] hover:text-foreground-strong"
      aria-label="클래스 홈페이지 열기"
      title="클래스 홈페이지"
    >
      <House size={18} />
    </button>
  );
}
