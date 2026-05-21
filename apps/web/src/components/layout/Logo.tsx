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
 * - 로고 이미지가 지정된 경우만 노출. 미지정(text mode/inherit fallback)이면 영역 자체 숨김.
 * - loaded 전에는 깜빡임 방지를 위해 null(미렌더).
 * - 노출 시 h-12(ClassDropdown과 동일 높이).
 */
export function Logo({ mode, text, image, loaded }: LogoProps) {
  if (!loaded) return null;
  if (mode !== 'image' || !image) return null;
  return (
    <div className="flex h-12 w-full items-center justify-center border-b border-[#2c2e35] bg-[#2c2e35] px-3">
      <img src={image} alt={text ? `${text} 로고` : 'Campfire 로고'} className="max-h-8 max-w-full object-contain" />
    </div>
  );
}
