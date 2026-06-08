'use client';

interface LogoProps {
  /** 클래스 자체 로고 이미지 URL. null이면 미렌더. */
  image: string | null;
  /** alt 텍스트용 클래스 이름. */
  className?: string;
  /** branding fetch 완료 여부. false면 깜빡임 방지를 위해 미렌더. */
  loaded: boolean;
}

/** 클래스 로고 미등록(또는 branding 로드 전) 시 표시할 기본 로고 — 멋쟁이사자처럼 브랜드 마크. */
const DEFAULT_LOGO = '/likelion_kor_logo_renew.svg';

/**
 * 사이드바 클래스 셀렉트 좌측 로고. 여백 있는 정사각형으로 노출.
 *
 * - 클래스에 로고 이미지가 등록돼 있으면 그 로고, 미등록이면 기본 likelion 로고.
 * - branding 로드 전에는 잘못된 클래스 로고 깜빡임 방지를 위해 기본 로고를 먼저 노출.
 * - h-12로 셀렉트와 동일 높이, w-12 정사각형 + 내부 패딩.
 */
export function Logo({ image, className, loaded }: LogoProps) {
  const useClassLogo = loaded && !!image;
  const src = useClassLogo ? image! : DEFAULT_LOGO;
  return (
    <div className="flex h-12 w-12 shrink-0 items-center justify-center border-b border-border-strong dark:border-surface-panel p-2">
      <img
        src={src}
        alt={useClassLogo ? (className ? `${className} 로고` : '클래스 로고') : '멋쟁이사자처럼 로고'}
        className="max-h-full max-w-full object-contain"
      />
    </div>
  );
}
