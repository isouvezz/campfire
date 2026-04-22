/**
 * k6 부하 테스트: 채팅 REST API
 *
 * 시나리오: 50명의 사용자가 동시에 메시지 전송 + 히스토리 조회
 *
 * 실행:
 *   k6 run --env BASE_URL=http://localhost:3000 infra/k6/chat-rest.js
 *
 * 사전 조건:
 *   - Docker Compose 실행 (PostgreSQL, Redis)
 *   - pnpm db:push && pnpm db:seed 완료
 *   - apps/web dev 서버 실행 중
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
const CHANNEL_ID = __ENV.CHANNEL_ID || 'ch-general';

// Custom metrics
const messageSendDuration = new Trend('chat_message_send_duration', true);
const messageHistoryDuration = new Trend('chat_message_history_duration', true);
const errorRate = new Rate('errors');

export const options = {
  scenarios: {
    chat_load: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 10 }, // ramp up
        { duration: '1m', target: 50 }, // peak
        { duration: '30s', target: 50 }, // sustain
        { duration: '30s', target: 0 }, // ramp down
      ],
    },
  },
  thresholds: {
    chat_message_send_duration: ['p(95)<200'], // p95 < 200ms
    chat_message_history_duration: ['p(95)<300'],
    errors: ['rate<0.05'], // error rate < 5%
  },
};

// 로그인하여 세션 쿠키 획득
function login() {
  const res = http.post(
    `${BASE_URL}/api/auth/callback/credentials`,
    JSON.stringify({
      email: 'student@likelion.org',
      password: 'password123',
    }),
    {
      headers: { 'Content-Type': 'application/json' },
      redirects: 0,
    },
  );

  return res.cookies;
}

export function setup() {
  // 테스트 전 한 번 로그인 (쿠키 반환)
  return { cookies: login() };
}

export default function (data) {
  const params = {
    headers: { 'Content-Type': 'application/json' },
    cookies: data.cookies,
  };

  // 1. 메시지 전송
  const sendStart = Date.now();
  const sendRes = http.post(
    `${BASE_URL}/api/v1/channels/${CHANNEL_ID}/messages`,
    JSON.stringify({ content: `Load test message from VU ${__VU} at ${Date.now()}` }),
    params,
  );
  messageSendDuration.add(Date.now() - sendStart);

  check(sendRes, {
    'message sent (201)': (r) => r.status === 201,
  }) || errorRate.add(1);

  sleep(1);

  // 2. 히스토리 조회
  const historyStart = Date.now();
  const historyRes = http.get(
    `${BASE_URL}/api/v1/channels/${CHANNEL_ID}/messages?limit=50`,
    params,
  );
  messageHistoryDuration.add(Date.now() - historyStart);

  check(historyRes, {
    'history loaded (200)': (r) => r.status === 200,
    'has messages': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.data && body.data.length > 0;
      } catch {
        return false;
      }
    },
  }) || errorRate.add(1);

  sleep(2);
}
