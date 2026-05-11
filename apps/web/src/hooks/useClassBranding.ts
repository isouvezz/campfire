import { useEffect, useState } from 'react';
import { resolveBranding, type BrandingResolution, type PlatformBranding } from '@/lib/branding';

interface ClassBrandingFetched {
  brandingMode: string;
  brandingText: string | null;
  brandingImage: string | null;
  name: string;
}

const REFRESH_EVENT = 'campfire:class-branding:refresh';

export function dispatchClassBrandingRefresh(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(REFRESH_EVENT));
  }
}

export function useClassBranding(classId: string | null): BrandingResolution {
  const [resolution, setResolution] = useState<BrandingResolution>({
    mode: 'text', text: '🔥 Campfire', image: null,
  });

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const platformRes = await fetch('/api/v1/platform/branding').then((r) => r.ok ? r.json() : null).catch(() => null);
      const platform: PlatformBranding = platformRes?.data ?? { mode: 'text', text: 'Campfire', image: null };

      let cls: ClassBrandingFetched | null = null;
      if (classId) {
        const r = await fetch(`/api/v1/classes/${classId}`).then((r) => r.ok ? r.json() : null).catch(() => null);
        cls = r?.data ?? null;
      }
      if (cancelled) return;
      setResolution(resolveBranding(cls, platform));
    }
    void load();
    const handler = () => { void load(); };
    if (typeof window !== 'undefined') {
      window.addEventListener(REFRESH_EVENT, handler);
    }
    return () => {
      cancelled = true;
      if (typeof window !== 'undefined') {
        window.removeEventListener(REFRESH_EVENT, handler);
      }
    };
  }, [classId]);

  return resolution;
}
