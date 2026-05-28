import { useEffect, useState } from 'react';
import { resolveBranding, type BrandingResolution, type PlatformBranding } from '@/lib/branding';

interface ClassBrandingFetched {
  brandingMode: string;
  brandingText: string | null;
  brandingImage: string | null;
  homepageUrl: string | null;
  name: string;
}

const REFRESH_EVENT = 'campfire:class-branding:refresh';

export function dispatchClassBrandingRefresh(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(REFRESH_EVENT));
  }
}

export interface BrandingState extends BrandingResolution {
  /** API fetch 완료 여부. false면 호출처가 placeholder/skeleton 또는 미렌더 선택. */
  loaded: boolean;
  /**
   * 클래스 자체 로고 이미지(plataform 폴백 없음). 사이드바 좌측 로고 전용.
   * 미설정 클래스는 null → 호출처가 미렌더.
   */
  logoImage: string | null;
  /** 클래스 홈페이지 URL. 사이드바 우측 집 버튼 전용. 미설정이면 null → 버튼 미렌더. */
  homepageUrl: string | null;
}

export function useClassBranding(classId: string | null): BrandingState {
  // 초기값에 default text를 두면 fetch 전 "Campfire"가 깜빡임. loaded=false로 호출처가 미렌더 처리할 수 있게 함.
  const [state, setState] = useState<BrandingState>({
    mode: 'text', text: '', image: null, loaded: false, logoImage: null, homepageUrl: null,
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
      setState({
        ...resolveBranding(cls, platform),
        loaded: true,
        logoImage: cls?.brandingImage ?? null,
        homepageUrl: cls?.homepageUrl ?? null,
      });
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

  return state;
}
