'use client';

interface LogoProps {
  mode: 'text' | 'image';
  text: string;
  image: string | null;
  loaded: boolean;
}

/**
 * 사이드바 최상단 로고 영역. ClassDropdown 바로 위.
 *
 * - 높이는 ClassDropdown과 동일한 h-12 (48px).
 * - branding loaded 전에는 빈 placeholder(깜빡임 방지).
 * - image mode: 클래스/플랫폼 brandingImage 표시(최대 h-8, contain).
 * - text mode: brandingText(또는 fallback "Campfire") 표시.
 */
export function Logo({ mode, text, image, loaded }: LogoProps) {
  if (!loaded) {
    return <div className="h-12 border-b border-[#2c2e35]" aria-hidden />;
  }
  if (mode === 'image' && image) {
    return (
      <div className="flex h-12 w-full items-center justify-center border-b border-[#2c2e35] bg-[#2c2e35] px-3">
        <img
          src={image}
          alt={text || 'Logo'}
          className="max-h-8 max-w-full object-contain"
        />
      </div>
    );
  }
  return (
    <div className="flex h-12 w-full items-center border-b border-[#2c2e35] bg-[#2c2e35] px-3 text-sm font-bold text-white">
      <span className="truncate">{text || 'Campfire'}</span>
    </div>
  );
}
