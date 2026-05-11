export interface BrandingInput {
  brandingMode: string;
  brandingText: string | null;
  brandingImage: string | null;
  name: string;
}

export interface PlatformBranding {
  mode: 'text' | 'image';
  text: string;
  image: string | null;
}

export interface BrandingResolution {
  mode: 'text' | 'image';
  text: string;
  image: string | null;
}

const FALLBACK_TEXT = '🔥 Campfire';

export function resolveBranding(
  cls: BrandingInput | null,
  platform: PlatformBranding,
): BrandingResolution {
  if (!cls || cls.brandingMode === 'inherit') {
    if (platform.mode === 'image' && platform.image) {
      return { mode: 'image', text: platform.text || FALLBACK_TEXT, image: platform.image };
    }
    return { mode: 'text', text: platform.text || FALLBACK_TEXT, image: null };
  }
  if (cls.brandingMode === 'image' && cls.brandingImage) {
    return { mode: 'image', text: cls.name, image: cls.brandingImage };
  }
  if (cls.brandingMode === 'text' && cls.brandingText) {
    return { mode: 'text', text: cls.brandingText, image: null };
  }
  return { mode: 'text', text: platform.text || FALLBACK_TEXT, image: null };
}
