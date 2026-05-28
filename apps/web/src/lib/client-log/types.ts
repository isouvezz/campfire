// 클라이언트 로그 공유 타입 — capture(client-logger)와 ingestion(API route)이 동일 계약 사용.
export type ClientLogLevel = 'error' | 'warn' | 'info';
export type ClientLogSource =
  | 'video' | 'voice' | 'socket' | 'media'      // 기존 수동 instrumentation
  | 'runtime' | 'promise' | 'react' | 'network'; // 신규 자동 포착

export interface Breadcrumb {
  t: number;                       // epoch ms
  type: 'navigation' | 'log';
  label: string;
  data?: Record<string, unknown>;
}

export interface ConsoleEntry {
  t: number;
  level: 'error' | 'warn';
  message: string;
}

export interface Diagnostics {
  digest?: string;
  componentStack?: string;
  breadcrumbs?: Breadcrumb[];
  device?: { viewport: [number, number]; screen: [number, number] };
  network?: { online: boolean; effectiveType?: string };
  console?: ConsoleEntry[];
  rawUA?: string;
}

export interface ClientLogPayload {
  level: ClientLogLevel;
  source: ClientLogSource;
  message: string;
  pathname?: string;
  stack?: string;
  fingerprint?: string;
  appVersion?: string;
  browser?: string;
  os?: string;
  diagnostics?: Diagnostics;
  context?: Record<string, unknown>;
}

export const VALID_LEVELS: ReadonlySet<string> = new Set(['error', 'warn', 'info']);
export const VALID_SOURCES: ReadonlySet<string> = new Set([
  'video', 'voice', 'socket', 'media', 'runtime', 'promise', 'react', 'network',
]);

// 크기 상한 (capture·ingestion 양쪽에서 사용).
export const LIMITS = {
  message: 1000,
  stack: 4000,
  breadcrumbs: 20,
  console: 10,
  diagnosticsJson: 20_000, // JSON.stringify 길이 상한
} as const;
