// Client-log page formatting + filter-query helpers.
// Extracted from page.tsx so level-badge palette, context-cell preview, and
// the filter URLSearchParams builder can be unit-tested without rendering
// the table or the date pickers.

export type ClientLogLevel = 'error' | 'warn' | 'info';
export type ClientLogSource = 'video' | 'voice' | 'socket' | 'media' | 'runtime' | 'promise' | 'react' | 'network';

// 'all' is a UI sentinel: "no filter". It is NOT a server-accepted level/source.
export const LEVELS = ['all', 'error', 'warn', 'info'] as const;
export const SOURCES = ['all', 'video', 'voice', 'socket', 'media', 'runtime', 'promise', 'react', 'network'] as const;

export type LevelFilter = (typeof LEVELS)[number];
export type SourceFilter = (typeof SOURCES)[number];

export interface LevelBadgeMeta {
  bg: string;
  text: string;
}

// Tailwind palette per log level. Unknown levels fall back to neutral zinc.
export const LEVEL_BADGE: Record<ClientLogLevel, LevelBadgeMeta> = {
  error: { bg: 'bg-red-500/10 border-red-500/30', text: 'text-red-300' },
  warn: { bg: 'bg-amber-500/10 border-amber-500/30', text: 'text-amber-300' },
  info: { bg: 'bg-blue-500/10 border-blue-500/30', text: 'text-blue-300' },
};

const FALLBACK_LEVEL_BADGE: LevelBadgeMeta = {
  bg: 'bg-zinc-500/10 border-zinc-500/30',
  text: 'text-zinc-300',
};

export function getLevelBadge(level: string): LevelBadgeMeta {
  return LEVEL_BADGE[level as ClientLogLevel] ?? FALLBACK_LEVEL_BADGE;
}

export interface ClientLogFilter {
  level: string;
  source: string;
  userSearch: string;
  dateFrom: string;
  dateTo: string;
  pathname: string;
  browser: string;
  appVersion: string;
}

// Build the /admin/api/v1/admin/client-log query string. Each filter is omitted
// when at its "no-filter" value: 'all' for level/source, empty string for the
// rest. Returns "" (not "?") so callers can `${base}${qs ? `?${qs}` : ''}`.
export function buildClientLogQueryString(filter: ClientLogFilter): string {
  const params = new URLSearchParams();
  if (filter.level && filter.level !== 'all') params.set('level', filter.level);
  if (filter.source && filter.source !== 'all') params.set('source', filter.source);
  if (filter.userSearch) params.set('user', filter.userSearch);
  if (filter.dateFrom) params.set('from', filter.dateFrom);
  if (filter.dateTo) params.set('to', filter.dateTo);
  if (filter.pathname) params.set('pathname', filter.pathname);
  if (filter.browser) params.set('browser', filter.browser);
  if (filter.appVersion) params.set('appVersion', filter.appVersion);
  return params.toString();
}

// Stringify a context value for inline display. Objects (incl. arrays) are
// JSON-stringified; null becomes "-" so the UI never shows "null".
export function stringifyContextValue(value: unknown): string {
  if (value === null || value === undefined) return '-';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

// Inline preview shown when ContextCell is collapsed: at most the first two
// keys, comma-separated. Empty/null context returns "" so the caller can hide
// the whole cell.
export function buildContextPreview(
  context: Record<string, unknown> | null,
  limit = 2,
): string {
  if (!context) return '';
  const entries = Object.entries(context);
  if (entries.length === 0) return '';
  return entries
    .slice(0, limit)
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join(', ');
}

// True when context is null OR an empty object. Used to decide whether to
// render "—" instead of an expandable cell.
export function isContextEmpty(context: Record<string, unknown> | null): boolean {
  if (!context) return true;
  return Object.keys(context).length === 0;
}

// Filter labels: 'all' renders as the Korean blanket label, every other value
// renders as itself. Used by both <select> dropdowns.
export function levelOptionLabel(level: LevelFilter): string {
  return level === 'all' ? '레벨 전체' : level;
}

export function sourceOptionLabel(source: SourceFilter): string {
  return source === 'all' ? '소스 전체' : source;
}
