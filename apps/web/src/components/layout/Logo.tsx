'use client';

interface LogoProps {
  /** 클래스 자체 로고 이미지 URL. null이면 미렌더. */
  image: string | null;
  /** alt 텍스트용 클래스 이름. */
  className?: string;
  /** branding fetch 완료 여부. false면 깜빡임 방지를 위해 미렌더. */
  loaded: boolean;
}

/**
 * 사이드바 클래스 셀렉트 좌측 로고. 여백 있는 정사각형으로 노출.
 *
 * - 클래스에 로고 이미지가 등록된 경우에만 노출. 미등록이면 미렌더(영역 없음).
 * - loaded 전에는 미렌더(깜빡임 방지).
 * - h-12로 셀렉트와 동일 높이, w-12 정사각형 + 내부 패딩.
 */
export function Logo({ image, className, loaded }: LogoProps) {
  if (!loaded || !image) return null;
  return (
    <div className="flex h-12 w-12 shrink-0 items-center justify-center border-b border-border-strong dark:border-surface-panel p-2">
      <img
        src={image}
        alt={className ? `${className} 로고` : '클래스 로고'}
        className="max-h-full max-w-full object-contain"
      />
    </div>
  );
}
