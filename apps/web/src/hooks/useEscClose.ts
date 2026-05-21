'use client';

import { useEffect } from 'react';

/**
 * ESC 키로 모달/드롭다운 닫기. WCAG 2.1.1 (keyboard) 준수.
 *
 * 사용: 모달 mount 시 useEscClose(onClose) 호출. unmount 시 자동 cleanup.
 */
export function useEscClose(onClose: () => void): void {
  useEffect(() => {
    function handler(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handler);
    return () => { window.removeEventListener('keydown', handler); };
  }, [onClose]);
}
