/**
 * 중앙 환경 변수 모듈.
 *
 * 직접 process.env 참조를 금지하고 본 모듈을 경유한다 (CLAUDE.md 규칙).
 * NEXT_PUBLIC_* 는 Next.js가 client 번들에 inline하므로 그대로 노출 OK.
 * 그 외는 server-only — client 컴포넌트에서 import 시 빌드는 통과하지만 runtime에 undefined.
 */
function required(key: string): string {
  const val = process.env[key];
  if (!val) throw new Error(`Missing env: ${key}`);
  return val;
}

function optional(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

function optionalNullable(key: string): string | undefined {
  return process.env[key];
}

export const env = {
  nodeEnv: optional('NODE_ENV', 'development'),
  isProduction: process.env['NODE_ENV'] === 'production',

  auth: {
    /** AUTH_SECRET — JWT 서명·검증. 없으면 인증 동작 자체가 깨지므로 lazy required. */
    secret: () => required('AUTH_SECRET'),
    nextauthUrl: optional('NEXTAUTH_URL', ''),
  },

  sso: {
    /** likelion 핸드오프 토큰 HS256 검증 시크릿. 미설정 시 SSO 입장만 깨지므로 lazy required. */
    likelionSecret: () => required('LIKELION_SSO_SECRET'),
  },

  /**
   * glob-auth(중앙 OAuth2/OIDC IdP) OAuth Authorization Code 연동.
   * bootcamp(glob-rusk)/glob-web과 동일한 클라이언트(authorize-test)·값 재사용.
   * 키는 campfire 컨벤션(UPPER_SNAKE) — glob-rusk의 소문자 키와 1:1 대응(아래 주석 참조).
   * 단 OAUTH_REDIRECT_URL 값만 campfire(3000), glob-rusk는 5000.
   * 미설정 시 /oauth/* 입장만 깨지므로 lazy required (앱 부팅엔 영향 없음).
   */
  globauth: {
    /** 인가 엔드포인트. (glob-rusk: oauth_authorization_endpoint) */
    authorizeEndpoint: () => required('OAUTH_AUTHORIZATION_ENDPOINT'),
    /** 토큰 엔드포인트. (glob-rusk: oauth_token_endpoint) */
    tokenEndpoint: () => required('OAUTH_TOKEN_ENDPOINT'),
    /** userinfo 베이스 — `${apiEndpoint}/me`. auth와 다른 호스트(api.glob-dev). (glob-rusk: api_endpoint) */
    apiEndpoint: () => required('API_ENDPOINT'),
    clientId: () => required('OAUTH_CLIENT_ID'),
    clientSecret: () => required('OAUTH_CLIENT_SECRET'),
    /** campfire 콜백 — 값만 3000(IdP에 사전등록됨). (glob-rusk: oauth_redirect_url) */
    redirectUri: () => required('OAUTH_REDIRECT_URL'),
    /** 요청 scope. (glob-rusk: oauth_scope) */
    scope: () => optional('OAUTH_SCOPE', 'openid profile'),
  },

  livekit: {
    apiKey: () => required('LIVEKIT_API_KEY'),
    apiSecret: () => required('LIVEKIT_API_SECRET'),
    /** LiveKit server-side host. 미지정 시 publicUrl transform 또는 docker-compose 기본값 사용. */
    host: optionalNullable('LIVEKIT_HOST'),
    /** client에 노출되는 wss URL (NEXT_PUBLIC_*) */
    publicUrl: optionalNullable('NEXT_PUBLIC_LIVEKIT_URL'),
  },

  oci: {
    namespace: optional('OCI_STORAGE_NAMESPACE', ''),
    bucket: optional('OCI_STORAGE_BUCKET', 'campfire-uploads'),
    region: optional('OCI_STORAGE_REGION', optional('OCI_REGION', 'ap-chuncheon-1')),
    accessKey: optional('OCI_STORAGE_ACCESS_KEY', ''),
    secretKey: optional('OCI_STORAGE_SECRET_KEY', ''),
  },

  redis: {
    /** Docker compose 운영 + 로컬 모두 호환. compose 외부에선 .env.local로 override. */
    url: optional('REDIS_URL', 'redis://localhost:6379'),
  },

  /** Socket.io API 서비스 endpoint (client에서 socket.io 연결용) */
  api: {
    publicUrl: optional('NEXT_PUBLIC_API_URL', 'http://localhost:3001'),
  },

  /** 클라이언트 번들에 inline되는 앱 버전. 빌드 타임 미주입 시 undefined. */
  appVersion: process.env['NEXT_PUBLIC_APP_VERSION'] || undefined,

  /** 비속어 감지 알림 Slack 인커밍 웹훅 URL. 미설정 시 알림 no-op. server-only. */
  slackModerationWebhookUrl: optionalNullable('SLACK_MODERATION_WEBHOOK_URL'),
  /** 앱 공개 베이스 URL. Slack 알림 링크 생성에 사용. server-only. */
  appBaseUrl: optional('APP_BASE_URL', 'https://campfire.likelion.net'),

  /** web → api 내부 호출 (AutoMessage 스케줄러 동기화) */
  internalScheduler: {
    url: optional('INTERNAL_SCHEDULER_URL', 'http://localhost:3001'),
    token: optional('INTERNAL_SCHEDULER_TOKEN', ''),
  },

  /**
   * STT 파이프라인 (docs/stt-pipeline.md 참조).
   * 데이터 플레인은 브라우저 ↔ Daglo 도커 직결, 백엔드는 슬롯 분배만 담당.
   */
  stt: {
    /** STT 마스터 스위치. false면 슬롯 할당 API가 503 응답. */
    enabled: optional('STT_ENABLED', 'false'),
    /**
     * Daglo 도커 풀 JSON. 예시:
     * `[{"id":"daglo-1","url":"wss://stt.campfire.../daglo-1","maxSlots":3}]`
     * 비어있으면 풀 미구성 — API가 503 응답.
     */
    dagloPool: optional('STT_DAGLO_POOL', '[]'),
    /** Daglo → Campfire callback 검증 시크릿 (HMAC 또는 Bearer). */
    callbackSecret: optional('STT_CALLBACK_SECRET', ''),
    /** 풀 헬스체크 주기(초). */
    healthIntervalSec: optional('STT_HEALTH_INTERVAL_SEC', '30'),
    /** down 판정 연속 실패 횟수. */
    healthFailThreshold: optional('STT_HEALTH_FAIL_THRESHOLD', '3'),
    /** 자동 증설 마스터 스위치. 'true'가 아니면 리코실러 no-op(기존 정적 동작). */
    autoscaleEnabled: optional('STT_AUTOSCALE_ENABLED', 'false'),
    /** S — Vosk 컨테이너 1개가 동시에 처리하는 강의(슬롯) 수. 측정값. */
    slotsPerContainer: optional('STT_SLOTS_PER_CONTAINER', '3'),
    /** M — 호스트 1대에 띄울 수 있는 최대 컨테이너 수. 측정값. */
    maxContainers: optional('STT_MAX_CONTAINERS', '4'),
    /** 웜 스페어(여유) 슬롯. '' 이면 slotsPerContainer 값으로 폴백(한 컨테이너분). */
    warmSpareSlots: optional('STT_WARM_SPARE_SLOTS', ''),
    /** 스케일다운 쿨다운(초). 여유가 이 시간 지속돼야 한 대 감축. */
    scaledownCooldownSec: optional('STT_SCALEDOWN_COOLDOWN_SEC', '600'),
    /** 클라이언트 사이드 게이트 — NEXT_PUBLIC_* 로 번들 inline.
     * 직접 dot access — Next.js webpack은 `process.env.NEXT_PUBLIC_*`만
     * string replacement로 클라 번들에 inline함. `process.env[key]` 같은
     * dynamic indexing은 inline 안 되고 런타임 평가 → 클라엔 `process.env`가
     * 비어있어 항상 undefined → fallback 'false'. 그래서 `optional()` 우회.
     * (livekit.publicUrl/api.publicUrl도 같은 문제 가능 — 향후 점검 필요) */
    publicEnabled: process.env['NEXT_PUBLIC_STT_ENABLED'] ?? 'false',
  },

  /**
   * ALEX(AI 학습 튜터) 챗봇 — DM 연동.
   * botUserId 미설정 시 라우트가 name='ALEX' BOT 유저로 폴백 조회한다 (로컬 개발 편의).
   * server-only — 클라이언트엔 봇 id를 노출하지 않고 전용 라우트(/api/v1/dm/alex)가 resolve.
   */
  alex: {
    botUserId: optionalNullable('ALEX_BOT_USER_ID'),
  },
} as const;
