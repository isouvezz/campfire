'use client';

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

export interface MediaSettings {
  audioInputId?: string;
  videoInputId?: string;
  audioOutputId?: string;
  backgroundEffect: BackgroundEffect;
  customBackgrounds: string[];
}

const DEFAULT_SETTINGS: MediaSettings = {
  backgroundEffect: { mode: 'none' },
  customBackgrounds: [],
};

export function getMediaSettings(): MediaSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(KEY);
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
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // localStorage 쿼터 초과 — 조용히 무시 (사용자 업로드 이미지가 너무 크면 발생 가능하나 URL만 저장하므로 사실상 없음)
  }
  return next;
}

export function addCustomBackground(url: string): MediaSettings {
  const current = getMediaSettings();
  if (current.customBackgrounds.includes(url)) return current;
  return saveMediaSettings({ customBackgrounds: [...current.customBackgrounds, url] });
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
