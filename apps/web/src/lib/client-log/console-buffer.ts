import { LIMITS } from './types';
import type { ConsoleEntry } from './types';

const buffer: ConsoleEntry[] = [];
let installed = false;

function stringifyArg(a: unknown): string {
  if (typeof a === 'string') return a;
  if (a instanceof Error) return a.message;
  try { return JSON.stringify(a); } catch { return String(a); }
}

// console.error/warn를 감싸 최근 N개를 버퍼링. 원본은 항상 호출. 재귀·예외로 콘솔을 깨지 않는다.
export function installConsoleCapture(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  (['error', 'warn'] as const).forEach((lvl) => {
    const orig = console[lvl].bind(console);
    console[lvl] = (...args: unknown[]) => {
      try {
        buffer.push({ t: Date.now(), level: lvl, message: args.map(stringifyArg).join(' ').slice(0, 300) });
        if (buffer.length > LIMITS.console) buffer.splice(0, buffer.length - LIMITS.console);
      } catch { /* 콘솔 캡처가 앱을 깨지 않도록 silent */ }
      orig(...args);
    };
  });
}

export function getConsoleEntries(): ConsoleEntry[] {
  return buffer.slice();
}

// 테스트 전용.
export function _resetConsoleBuffer(): void {
  buffer.length = 0;
  installed = false;
}
