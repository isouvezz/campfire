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

  /**
   * ALEX(AI 학습 튜터) 챗봇 연동. ALEX와의 DM에 사람이 글을 쓰면 서버가 ALEX API를 호출해
   * 답변을 ALEX 봇 메시지로 게시한다. apiUrl 미설정 시 호출 자체를 건너뜀(기능 off).
   */
  alex: {
    /** ALEX POST 엔드포인트 전체 URL. 예: http://localhost:8000/chat 또는 https://api.likelion.net/api/common/alex/chat */
    apiUrl: optional('ALEX_API_URL', ''),
    /** verify_alex_api_key용 키. 설정 시 X-API-Key 헤더로 전송, 미설정 시 헤더 생략. */
    apiKey: optional('ALEX_API_KEY', ''),
    /** 시딩한 ALEX User.id. 미설정 시 자동응답 비활성. */
    botUserId: optional('ALEX_BOT_USER_ID', ''),
    /** RAG+LLM이라 응답이 느릴 수 있어 넉넉히. */
    timeoutMs: parseInt(optional('ALEX_TIMEOUT_MS', '20000'), 10),
  },
} as const;
