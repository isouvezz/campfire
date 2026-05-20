'use client';

import type { PipPosition } from '@/lib/media-settings';

/**
 * 카메라 PiP 위치 — 영상 채널 PiP와 별도 localStorage 키 사용.
 * 두 PiP를 사용자가 독립 드래그할 수 있어야 하므로 분리.
 */
const KEY = 'campfire:camera-pip-position:v1';
const MINIMIZED_KEY = 'campfire:camera-pip-minimized:v1';

export function getCameraPipMinimized(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(MINIMIZED_KEY) === '1';
  } catch {
    return false;
  }
}

export function setCameraPipMinimized(value: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MINIMIZED_KEY, value ? '1' : '0');
  } catch {
    /* noop */
  }
}

export function getCameraPipPosition(): PipPosition | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(KEY);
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
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(pos));
  } catch {
    /* quota or private mode — silently ignore */
  }
}
