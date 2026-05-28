'use client';

import { safeLocalStorage } from '@/lib/storage';

const KEY = 'campfire:media-settings:v1';

export interface PresetBackground {
  url: string;
  label: string;
}

/** 화상/음성 채널에서 가상 배경으로 사용할 프리셋 이미지 (public/backgrounds/) */
export const PRESET_BACKGROUNDS: PresetBackground[] = [
  { url: '/backgrounds/campfire.svg', label: '캠프파이어' },
  { url: '/backgrounds/office.svg', label: '오피스 블루' },
  { url: '/backgrounds/forest.svg', label: '숲' },
  { url: '/backgrounds/sunset.svg', label: '선셋' },
  { url: '/backgrounds/midnight.svg', label: '한밤중' },
];

export type BackgroundMode = 'none' | 'blur' | 'virtual';

export interface BackgroundEffect {
  mode: BackgroundMode;
  blurRadius?: number;
  imagePath?: string;
}

export type VideoLayout = 'grid' | 'focus';

export interface PipPosition {
  x: number;
  y: number;
}

export interface MediaSettings {
  audioInputId?: string;
  videoInputId?: string;
  audioOutputId?: string;
  backgroundEffect: BackgroundEffect;
  customBackgrounds: string[];
  noiseSuppression: boolean;
  /** WebRTC 자동 게인 제어. 노트북 내장 마이크에서 약한 신호 증폭 시 화이트 노이즈도 같이 증폭 → default OFF.
   *  desktop 사용자가 음량 부족하면 토글로 켤 수 있음. */
  autoGainControl: boolean;
  videoLayout: VideoLayout;
  /** 화상 PiP 좌상단 좌표(px) — 사용자가 드래그로 마지막에 둔 위치. 없으면 우측 하단 default */
  pipPosition?: PipPosition;
  /** 화상 PiP 가로폭(px) — 크기 프리셋 토글로 마지막에 둔 값. 없으면 뷰포트 기반 default */
  pipWidth?: number;
  /** PiP 실시간 얼굴 오버레이 표시 (기본 ON). */
  faceOverlayEnabled?: boolean;
}

const DEFAULT_SETTINGS: MediaSettings = {
  backgroundEffect: { mode: 'none' },
  customBackgrounds: [],
  noiseSuppression: true,
  autoGainControl: false,
  videoLayout: 'focus',
  faceOverlayEnabled: true,
};

export function getMediaSettings(): MediaSettings {
  try {
    const raw = safeLocalStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<MediaSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      backgroundEffect: parsed.backgroundEffect ?? DEFAULT_SETTINGS.backgroundEffect,
      customBackgrounds: Array.isArray(parsed.customBackgrounds) ? parsed.customBackgrounds : [],
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveMediaSettings(patch: Partial<MediaSettings>): MediaSettings {
  const next = { ...getMediaSettings(), ...patch };
  safeLocalStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function addCustomBackground(url: string): MediaSettings {
  const current = getMediaSettings();
  if (current.customBackgrounds.includes(url)) return current;
  return saveMediaSettings({ customBackgrounds: [...current.customBackgrounds, url] });
}

export function getPipPosition(): PipPosition | undefined {
  const saved = getMediaSettings().pipPosition;
  if (!saved) return undefined;
  if (typeof saved.x !== 'number' || typeof saved.y !== 'number') return undefined;
  return saved;
}

export function savePipPosition(p: PipPosition): void {
  saveMediaSettings({ pipPosition: p });
}

export function getPipWidth(): number | undefined {
  const w = getMediaSettings().pipWidth;
  return typeof w === 'number' && w > 0 ? w : undefined;
}

export function savePipWidth(w: number): void {
  saveMediaSettings({ pipWidth: w });
}

export function removeCustomBackground(url: string): MediaSettings {
  const current = getMediaSettings();
  const next = current.customBackgrounds.filter((u) => u !== url);
  const patch: Partial<MediaSettings> = { customBackgrounds: next };
  if (current.backgroundEffect.mode === 'virtual' && current.backgroundEffect.imagePath === url) {
    patch.backgroundEffect = { mode: 'none' };
  }
  return saveMediaSettings(patch);
}

/** 마이크 트랙에 Krisp 노이즈 캔슬레이션을 적용. 성공 여부를 반환 (실패 시 호출자가 토글을 OFF로 되돌리고 안내) */
export async function applyNoiseSuppression(
  track: import('livekit-client').LocalAudioTrack | undefined,
  enabled: boolean,
): Promise<boolean> {
  if (!track) return false;
  try {
    if (enabled) {
      const { KrispNoiseFilter, isKrispNoiseFilterSupported } = await import('@livekit/krisp-noise-filter');
      if (!isKrispNoiseFilterSupported()) return false;
      await track.setProcessor(KrispNoiseFilter());
    } else {
      await track.stopProcessor();
    }
    return true;
  } catch (err) {
    console.warn('[media-settings] noise suppression apply failed', err);
    return false;
  }
}
