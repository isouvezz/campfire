'use client';

import type { PipPosition } from '@/lib/media-settings';
import { safeLocalStorage } from '@/lib/storage';

/**
 * 카메라 PiP 위치 — 영상 채널 PiP와 별도 localStorage 키 사용.
 * 두 PiP를 사용자가 독립 드래그할 수 있어야 하므로 분리.
 */
const KEY = 'campfire:camera-pip-position:v1';
const MINIMIZED_KEY = 'campfire:camera-pip-minimized:v1';

export function getCameraPipMinimized(): boolean {
  return safeLocalStorage.getItem(MINIMIZED_KEY) === '1';
}

export function setCameraPipMinimized(value: boolean): void {
  safeLocalStorage.setItem(MINIMIZED_KEY, value ? '1' : '0');
}

export function getCameraPipPosition(): PipPosition | null {
  try {
    const raw = safeLocalStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as PipPosition).x === 'number' &&
      typeof (parsed as PipPosition).y === 'number'
    ) {
      return parsed as PipPosition;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveCameraPipPosition(pos: PipPosition): void {
  safeLocalStorage.setItem(KEY, JSON.stringify(pos));
}
