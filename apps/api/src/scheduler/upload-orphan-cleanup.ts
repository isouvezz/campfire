import { S3Client, ListObjectsV2Command, DeleteObjectsCommand } from '@aws-sdk/client-s3';
import { prisma } from '../lib/prisma.js';
import { registerCron } from '../lib/cron-registry.js';
import { config } from '../config/env.js';

/**
 * OCI uploads bucket orphan cleanup — 매일 KST 04:30.
 *
 * 배경: /api/v1/upload route가 사용자 첨부를 OCI bucket에 업로드 후 URL을 응답.
 * 사용자가 메시지 전송 취소/네트워크 끊김 시 그 파일은 attachments 테이블에 참조되지 않아
 * bucket에 영구 잔존 → 비용 누적 + 데이터 거버넌스 위반.
 *
 * 로직:
 *  1. OCI bucket의 **루트** 객체만 list (delimiter='/'로 captures/, recordings/ prefix 제외)
 *  2. UUID 형식(`<uuid>.<ext>`) 객체만 후보로 — uploads route가 randomUUID()로 생성
 *  3. LastModified가 24시간 이내 = 보존 (사용자가 업로드 중일 가능성)
 *  4. attachments.url에서 key 추출 → bucket 후보와 diff → orphan 도출
 *  5. orphan을 DeleteObjects(batch 1000)로 삭제 (dry-run이면 count만 로그)
 *
 * 안전장치:
 *  - dry-run 기본 ON (UPLOAD_ORPHAN_CLEANUP_DRY_RUN=false로 비활성)
 *  - list pagination 최대 100 pages (~100K 객체/run) — 폭주 방지
 *  - cleanup 대상은 루트 UUID 객체만. captures/, recordings/ 등 prefix 객체는 절대 건드리지 않음
 *  - OCI 미설정 시 즉시 return (개발 환경 안전)
 */
const MAX_LIST_PAGES = 100;
const PROTECT_WINDOW_MS = 24 * 60 * 60 * 1000; // 24h
const BATCH_DELETE_SIZE = 1000;

// `<uuid>.<ext>` — uploads route가 생성하는 형식. UUID v4 hyphen 8-4-4-4-12 + 확장자 1~10자.
const UUID_KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{1,10}$/i;

export async function initUploadOrphanCleanupScheduler(): Promise<void> {
  await registerCron({
    name: 'upload-orphan-cleanup',
    expression: '30 4 * * *',
    description: 'OCI uploads bucket orphan 객체 정리 (DB attachments 미참조 + 24h 경과)',
    fn: runCleanup,
  });
  // eslint-disable-next-line no-console
  console.log(`[upload-orphan-cleanup] registered daily 04:30 KST (dryRun=${config.uploadOrphanCleanupDryRun})`);
}

export interface CleanupStats {
  listed: number;
  candidates: number;
  protectedRecent: number;
  referenced: number;
  orphans: number;
  deleted: number;
  dryRun: boolean;
  errors: number;
}

export async function runCleanup(): Promise<CleanupStats> {
  const stats: CleanupStats = {
    listed: 0,
    candidates: 0,
    protectedRecent: 0,
    referenced: 0,
    orphans: 0,
    deleted: 0,
    dryRun: config.uploadOrphanCleanupDryRun,
    errors: 0,
  };

  if (!config.oci.namespace || !config.oci.accessKey || !config.oci.secretKey) {
    // eslint-disable-next-line no-console
    console.warn('[upload-orphan-cleanup] OCI not configured — skip');
    return stats;
  }

  const s3 = new S3Client({
    region: 'us-east-1', // OCI S3 호환은 리전 무관 — endpoint가 결정
    endpoint: `https://${config.oci.namespace}.compat.objectstorage.${config.oci.region}.oraclecloud.com`,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.oci.accessKey,
      secretAccessKey: config.oci.secretKey,
    },
  });

  // 1) bucket 루트 객체 list (delimiter='/'로 sub-prefix 제외)
  const candidates: { key: string; lastModified: Date }[] = [];
  let continuationToken: string | undefined;
  for (let page = 0; page < MAX_LIST_PAGES; page++) {
    const resp = await s3.send(new ListObjectsV2Command({
      Bucket: config.oci.bucket,
      Delimiter: '/',
      ContinuationToken: continuationToken,
    }));
    const contents = resp.Contents ?? [];
    stats.listed += contents.length;
    for (const obj of contents) {
      if (!obj.Key || !obj.LastModified) continue;
      if (!UUID_KEY_RE.test(obj.Key)) continue;
      candidates.push({ key: obj.Key, lastModified: obj.LastModified });
    }
    if (!resp.IsTruncated) {
      continuationToken = undefined;
      break;
    }
    continuationToken = resp.NextContinuationToken;
    if (!continuationToken) break;
  }
  stats.candidates = candidates.length;
  if (continuationToken) {
    // eslint-disable-next-line no-console
    console.warn(`[upload-orphan-cleanup] hit MAX_LIST_PAGES=${MAX_LIST_PAGES} — partial scan`);
  }

  // 2) 24h 보호 윈도 적용
  const cutoff = Date.now() - PROTECT_WINDOW_MS;
  const aged = candidates.filter((c) => {
    if (c.lastModified.getTime() >= cutoff) {
      stats.protectedRecent++;
      return false;
    }
    return true;
  });
  if (aged.length === 0) {
    // eslint-disable-next-line no-console
    console.log(`[upload-orphan-cleanup] listed=${stats.listed} candidates=${stats.candidates} protected=${stats.protectedRecent} — no aged objects`);
    return stats;
  }

  // 3) attachments.url에서 key 집합 추출 — full URL 저장 형식: .../o/<encoded-key>
  const referenced = await loadReferencedKeys();
  stats.referenced = referenced.size;

  // 4) bucket 후보 - referenced = orphan
  const orphanKeys = aged.filter((c) => !referenced.has(c.key)).map((c) => c.key);
  stats.orphans = orphanKeys.length;

  if (orphanKeys.length === 0) {
    // eslint-disable-next-line no-console
    console.log(`[upload-orphan-cleanup] listed=${stats.listed} candidates=${stats.candidates} protected=${stats.protectedRecent} referenced=${stats.referenced} orphans=0`);
    return stats;
  }

  // 5) dry-run이면 삭제 안 함
  if (stats.dryRun) {
    // eslint-disable-next-line no-console
    console.log(`[upload-orphan-cleanup] DRY RUN — would delete ${orphanKeys.length} orphans (sample: ${orphanKeys.slice(0, 5).join(', ')})`);
    return stats;
  }

  // 6) batch delete
  for (let i = 0; i < orphanKeys.length; i += BATCH_DELETE_SIZE) {
    const chunk = orphanKeys.slice(i, i + BATCH_DELETE_SIZE);
    try {
      const resp = await s3.send(new DeleteObjectsCommand({
        Bucket: config.oci.bucket,
        Delete: { Objects: chunk.map((k) => ({ Key: k })), Quiet: true },
      }));
      stats.deleted += chunk.length - (resp.Errors?.length ?? 0);
      if (resp.Errors && resp.Errors.length > 0) {
        stats.errors += resp.Errors.length;
        // eslint-disable-next-line no-console
        console.error(`[upload-orphan-cleanup] ${resp.Errors.length} delete errors in batch`, resp.Errors.slice(0, 3));
      }
    } catch (err) {
      stats.errors += chunk.length;
      // eslint-disable-next-line no-console
      console.error('[upload-orphan-cleanup] batch delete failed', err);
    }
  }

  // eslint-disable-next-line no-console
  console.log(`[upload-orphan-cleanup] listed=${stats.listed} candidates=${stats.candidates} protected=${stats.protectedRecent} referenced=${stats.referenced} orphans=${stats.orphans} deleted=${stats.deleted} errors=${stats.errors}`);
  return stats;
}

/**
 * attachments 테이블의 url 컬럼에서 OCI key 추출.
 * URL 형식: `https://objectstorage.<region>.oraclecloud.com/n/<ns>/b/<bucket>/o/<encoded-key>`
 * 로컬 dev fallback (`/uploads/<file>`)이나 외부 URL은 무시 (어차피 bucket에 없으니 영향 X).
 */
async function loadReferencedKeys(): Promise<Set<string>> {
  const referenced = new Set<string>();
  const rows = await prisma.attachment.findMany({ select: { url: true } });
  for (const { url } of rows) {
    const key = extractOciKey(url);
    if (key) referenced.add(key);
  }
  return referenced;
}

export function extractOciKey(url: string): string | null {
  // `/o/<encoded-key>` 패턴만 매칭 — OCI compat S3·native URL 둘 다 호환
  const idx = url.indexOf('/o/');
  if (idx < 0) return null;
  const encoded = url.slice(idx + 3);
  try {
    return decodeURIComponent(encoded);
  } catch {
    return null;
  }
}
