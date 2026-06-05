'use client';

import type { PipPosition } from '@/lib/media-settings';
import { safeLocalStorage } from '@/lib/storage';

// 카메라 PiP와 별도 키 — 독립 드래그.
const KEY = 'campfire:voice-pip-position:v1';

export function getVoicePipPosition(): PipPosition | null {
  try {
    const raw = safeLocalStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object'
      && typeof (parsed as PipPosition).x === 'number'
      && typeof (parsed as PipPosition).y === 'number') {
      return parsed as PipPosition;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveVoicePipPosition(pos: PipPosition): void {
  safeLocalStorage.setItem(KEY, JSON.stringify(pos));
}
