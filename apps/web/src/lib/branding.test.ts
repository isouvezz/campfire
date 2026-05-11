import { describe, it, expect } from 'vitest';
import { resolveBranding, type BrandingResolution } from './branding';

const platform = { mode: 'text' as const, text: 'Campfire', image: null };

describe('resolveBranding', () => {
  it('클래스 없으면 platform default text 사용', () => {
    expect(resolveBranding(null, platform)).toEqual({
      mode: 'text',
      text: 'Campfire',
      image: null,
    } satisfies BrandingResolution);
  });

  it("class.brandingMode === 'inherit'이면 platform 사용", () => {
    const cls = { brandingMode: 'inherit', brandingText: 'foo', brandingImage: 'bar', name: 'classA' };
    expect(resolveBranding(cls, platform).text).toBe('Campfire');
  });

  it("class.brandingMode === 'text'이면 class.brandingText", () => {
    const cls = { brandingMode: 'text', brandingText: '내반', brandingImage: null, name: 'classA' };
    expect(resolveBranding(cls, platform)).toEqual({ mode: 'text', text: '내반', image: null });
  });

  it("class.brandingMode === 'image'이면 class.brandingImage", () => {
    const cls = { brandingMode: 'image', brandingText: null, brandingImage: 'https://oci/x.png', name: 'classA' };
    expect(resolveBranding(cls, platform)).toEqual({
      mode: 'image',
      text: 'classA',
      image: 'https://oci/x.png',
    });
  });

  it('platform mode가 image이고 class가 inherit이면 platform image 사용', () => {
    const platformImg = { mode: 'image' as const, text: 'Campfire', image: 'https://oci/p.png' };
    const cls = { brandingMode: 'inherit', brandingText: null, brandingImage: null, name: 'classA' };
    expect(resolveBranding(cls, platformImg)).toEqual({
      mode: 'image',
      text: 'Campfire',
      image: 'https://oci/p.png',
    });
  });

  it('platform 미설정이면 fallback "🔥 Campfire"', () => {
    const empty = { mode: 'text' as const, text: '', image: null };
    expect(resolveBranding(null, empty)).toEqual({
      mode: 'text',
      text: '🔥 Campfire',
      image: null,
    });
  });
});
