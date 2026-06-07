import dotenv from 'dotenv';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, '../../../../.env') });

function required(key: string): string {
  const val = process.env[key];
  if (!val) throw new Error(`Missing env: ${key}`);
  return val;
}

function optional(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

export const config = {
  port: parseInt(optional('API_PORT', '3001'), 10),
  cors: {
    origin: optional('CORS_ORIGIN', 'http://localhost:3000').split(',').map((s) => s.trim()),
  },
  database: {
    url: required('DATABASE_URL'),
  },
  redis: {
    url: optional('REDIS_URL', 'redis://localhost:6379'),
  },
  auth: {
    secret: required('AUTH_SECRET'),
  },
  internalToken: optional('INTERNAL_SCHEDULER_TOKEN', ''),
  oci: {
    namespace: optional('OCI_STORAGE_NAMESPACE', ''),
    bucket: optional('OCI_STORAGE_BUCKET', 'campfire-uploads'),
    region: optional('OCI_STORAGE_REGION', optional('OCI_REGION', 'ap-chuncheon-1')),
    accessKey: optional('OCI_STORAGE_ACCESS_KEY', ''),
    secretKey: optional('OCI_STORAGE_SECRET_KEY', ''),
  },
  /** orphan cleanup cron — true이면 삭제 안 하고 count만 로그. 운영 검증 후 false로 전환. */
  uploadOrphanCleanupDryRun: optional('UPLOAD_ORPHAN_CLEANUP_DRY_RUN', 'true').toLowerCase() !== 'false',
  /** 비속어 감지 알림 Slack 인커밍 웹훅 URL. 미설정 시 알림 no-op. */
  slackModerationWebhookUrl: optional('SLACK_MODERATION_WEBHOOK_URL', ''),
  /** 앱 공개 베이스 URL. Slack 알림 링크 생성에 사용. */
  appBaseUrl: optional('APP_BASE_URL', 'https://campfire.likelion.net'),
} as const;
