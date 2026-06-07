'use client';

import { useEffect } from 'react';

/**
 * ESC 키로 모달/드롭다운 닫기. WCAG 2.1.1 (keyboard) 준수.
 *
 * 사용: 모달 mount 시 useEscClose(onClose) 호출. unmount 시 자동 cleanup.
 *
 * 중첩 모달 안전: 여러 모달이 동시에 열려도 ESC는 **가장 나중에 마운트된(최상위)**
 * 핸들러 하나만 호출한다. (예전엔 각자 window 리스너를 붙여 ESC가 안/바깥 모달을 동시에
 * 닫았다.) 모듈 레벨 스택으로 최상위만 응답하게 한다. 단일 모달 동작은 불변.
 */
const escStack: Array<(e: KeyboardEvent) => void> = [];
let escListenerAttached = false;

function globalEscHandler(e: KeyboardEvent): void {
  if (e.key !== 'Escape') return;
  const top = escStack[escStack.length - 1];
  if (top) top(e);
}

export function useEscClose(onClose: () => void): void {
  useEffect(() => {
    const handler = () => onClose();
    escStack.push(handler);
    if (!escListenerAttached) {
      window.addEventListener('keydown', globalEscHandler);
      escListenerAttached = true;
    }
    return () => {
      const i = escStack.lastIndexOf(handler);
      if (i >= 0) escStack.splice(i, 1);
      if (escStack.length === 0 && escListenerAttached) {
        window.removeEventListener('keydown', globalEscHandler);
        escListenerAttached = false;
      }
    };
  }, [onClose]);
}
