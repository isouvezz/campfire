import { prisma } from '@/lib/prisma';

const TTL_MS = 30_000;

const ABSOLUTE_MAX_MESSAGE_LENGTH = 2000;

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
  txt: 'text/plain',
  csv: 'text/csv',
  json: 'application/json',
  zip: 'application/zip',
  gz: 'application/gzip',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export const DEFAULT_ALLOWED_MIME_TYPES: ReadonlySet<string> = new Set([
  'image/jpeg', 'image/png', 'image/gif', 'image/webp',
  'application/pdf',
  'text/plain', 'text/csv',
  'application/json',
  'application/zip', 'application/gzip', 'application/x-zip-compressed',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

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

export async function getAllowedMimeTypes(): Promise<ReadonlySet<string>> {
  const map = await loadAll();
  const raw = readString(map.get('site.allowedFileTypes'));
  if (!raw || raw.trim() === '') return DEFAULT_ALLOWED_MIME_TYPES;

  const exts = raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (exts.length === 0) return DEFAULT_ALLOWED_MIME_TYPES;

  const set = new Set<string>();
  for (const ext of exts) {
    const mime = EXT_TO_MIME[ext];
    if (mime) set.add(mime);
  }
  if (set.size === 0) return DEFAULT_ALLOWED_MIME_TYPES;
  return set;
}

export async function getMaxMessageLength(): Promise<number> {
  const map = await loadAll();
  const n = readNumber(map.get('site.maxMessageLength'));
  if (n === null || n <= 0) return ABSOLUTE_MAX_MESSAGE_LENGTH;
  return Math.min(n, ABSOLUTE_MAX_MESSAGE_LENGTH);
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

/**
 * STT 활성 여부 (env 보다 우선). 운영 중 즉시 끄기용.
 * default true — env가 false면 env가 게이트로 막으므로 여긴 켜둠.
 */
export async function isSttEnabled(): Promise<boolean> {
  try {
    const map = await loadAll();
    const b = readBoolean(map.get('stt.enabled'));
    if (b === null) return true;
    return b;
  } catch {
    return true;
  }
}

export type SttRoomKind = 'video' | 'lounge' | 'voice';
const ALL_STT_ROOM_KINDS: ReadonlySet<SttRoomKind> = new Set(['video', 'lounge', 'voice']);
const DEFAULT_STT_ROOM_KINDS: ReadonlySet<SttRoomKind> = new Set(['video']);

/**
 * STT 활성 룸 종류 화이트리스트. 기본 ["video"]만.
 * setting 값은 JSON 배열 문자열 또는 콤마 구분 문자열 둘 다 허용.
 */
export async function getSttAllowedRoomKinds(): Promise<ReadonlySet<SttRoomKind>> {
  try {
    const map = await loadAll();
    const raw = map.get('stt.allowedRoomKinds');
    const items = parseStringArray(raw);
    if (!items) return DEFAULT_STT_ROOM_KINDS;
    const set = new Set<SttRoomKind>();
    for (const item of items) {
      const v = item.trim().toLowerCase();
      if (ALL_STT_ROOM_KINDS.has(v as SttRoomKind)) set.add(v as SttRoomKind);
    }
    return set.size === 0 ? DEFAULT_STT_ROOM_KINDS : set;
  } catch {
    return DEFAULT_STT_ROOM_KINDS;
  }
}

/** 학생 마이크도 STT할지 여부. 기본 false. */
export async function isSttRecordStudents(): Promise<boolean> {
  try {
    const map = await loadAll();
    return readBoolean(map.get('stt.recordStudents')) === true;
  } catch {
    return false;
  }
}

/** 학생 동의 모달 표시 필수 여부. 기본 true. */
export async function isSttRequireConsent(): Promise<boolean> {
  try {
    const map = await loadAll();
    const b = readBoolean(map.get('stt.requireConsent'));
    if (b === null) return true;
    return b;
  } catch {
    return true;
  }
}

/** 클라이언트 재시도 최대 간격(초). 기본 300. */
export async function getSttRetryMaxDelaySec(): Promise<number> {
  try {
    const map = await loadAll();
    const n = readNumber(map.get('stt.retryMaxDelaySec'));
    if (n === null || n <= 0) return 300;
    return n;
  } catch {
    return 300;
  }
}

function parseStringArray(raw: unknown): string[] | null {
  if (Array.isArray(raw)) return raw.filter((x): x is string => typeof x === 'string');
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  if (trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string');
    } catch {
      // fallthrough to comma split
    }
  }
  return trimmed.split(',').map((s) => s.trim()).filter(Boolean);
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
