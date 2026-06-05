import { prisma } from '@/lib/prisma';
import { DEFAULT_ALLOWED_EXTENSIONS, DEFAULT_ALLOWED_MIME_TYPES, extensionsToMimes } from '@campfire/shared';

const TTL_MS = 30_000;

// 첨부 허용 목록은 @campfire/shared(file-types)가 단일 소스 — 여기서 재노출만.
export { DEFAULT_ALLOWED_MIME_TYPES };

const DEFAULT_ALLOWED_EXTENSIONS_SET: ReadonlySet<string> = new Set(DEFAULT_ALLOWED_EXTENSIONS);

interface CacheEntry {
  map: Map<string, unknown>;
  expiresAt: number;
}

let cache: CacheEntry | null = null;

async function loadAll(): Promise<Map<string, unknown>> {
  const now = Date.now();
  if (cache && cache.expiresAt > now) return cache.map;

  const rows = await prisma.systemSetting.findMany();
  const map = new Map<string, unknown>();
  for (const r of rows) map.set(r.key, r.value);
  cache = { map, expiresAt: now + TTL_MS };
  return map;
}

export function invalidateSystemSettings(): void {
  cache = null;
}

function readNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const n = parseInt(raw, 10);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function readString(raw: unknown): string | null {
  if (typeof raw === 'string') return raw;
  return null;
}

function readBoolean(raw: unknown): boolean | null {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') {
    const v = raw.toLowerCase();
    if (v === 'true' || v === '1' || v === 'yes') return true;
    if (v === 'false' || v === '0' || v === 'no') return false;
  }
  return null;
}

export async function getMaxUploadSizeBytes(): Promise<number> {
  const map = await loadAll();
  const mb = readNumber(map.get('site.maxUploadSize'));
  if (mb === null || mb <= 0) return 25 * 1024 * 1024;
  return mb * 1024 * 1024;
}

/**
 * 업로드 허용 확장자 집합. 관리자 설정(site.allowedFileTypes)을 읽되 알려진 안전 확장자로만 제한.
 * 비었거나 전부 미매핑이면 기본 목록 전체.
 */
export async function getAllowedExtensions(): Promise<ReadonlySet<string>> {
  const map = await loadAll();
  const raw = readString(map.get('site.allowedFileTypes'));
  if (!raw || raw.trim() === '') return DEFAULT_ALLOWED_EXTENSIONS_SET;

  const exts = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .filter((e) => DEFAULT_ALLOWED_EXTENSIONS_SET.has(e));
  if (exts.length === 0) return DEFAULT_ALLOWED_EXTENSIONS_SET;
  return new Set(exts);
}

/** 허용 MIME 집합(하위호환 — broadcast 등 MIME 기반 검증용). 확장자 집합에서 파생. */
export async function getAllowedMimeTypes(): Promise<ReadonlySet<string>> {
  const exts = await getAllowedExtensions();
  if (exts === DEFAULT_ALLOWED_EXTENSIONS_SET) return DEFAULT_ALLOWED_MIME_TYPES;
  return extensionsToMimes(exts);
}

export async function isRecordingEnabled(): Promise<boolean> {
  const map = await loadAll();
  const b = readBoolean(map.get('recording.enabled'));
  if (b === null) return true;
  return b;
}

export async function getMaxLoginAttempts(): Promise<number> {
  const map = await loadAll();
  const n = readNumber(map.get('auth.maxLoginAttempts'));
  if (n === null || n <= 0) return 5;
  return n;
}

export async function getSiteName(): Promise<string> {
  // Build/prerender 단계에서 DB 미접속이면 default 반환 (fail-open).
  // generateMetadata()가 빌드 시점에도 호출되므로 throw하면 prerender 실패.
  try {
    const map = await loadAll();
    const raw = map.get('site.name');
    const v = readString(raw);
    if (v && v.trim().length > 0) return v.trim();
  } catch {
    // DB 미접속 — default fallback
  }
  return 'Campfire';
}

export async function isMaintenanceMode(): Promise<boolean> {
  // 동일 — build 시점에 호출되더라도 false (정상)으로 안전 fallback.
  try {
    const map = await loadAll();
    const raw = map.get('maintenance.mode');
    return readBoolean(raw) === true;
  } catch {
    return false;
  }
}

export interface PlatformLogo {
  mode: 'text' | 'image';
  text: string;
  image: string | null;
}

export async function getPlatformLogo(): Promise<PlatformLogo> {
  try {
    const map = await loadAll();
    const text = readString(map.get('site.name')) ?? 'Campfire';
    const modeRaw = readString(map.get('site.logoMode'));
    const mode: 'text' | 'image' = modeRaw === 'image' ? 'image' : 'text';
    const image = readString(map.get('site.logoImage'));
    return { mode, text: text.trim() || 'Campfire', image };
  } catch {
    return { mode: 'text', text: 'Campfire', image: null };
  }
}
