/**
 * k6 부하 테스트: 400 CCU 채팅
 *
 * 시나리오: 400명 동시접속, 메시지 전송 + 히스토리 조회
 *
 * 실행:
 *   k6 run --env BASE_URL=http://localhost:3000 infra/k6/chat-400ccu.js
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
const CHANNEL_ID = __ENV.CHANNEL_ID || 'ch-general';

const messageSendDuration = new Trend('chat_message_send_duration', true);
const messageHistoryDuration = new Trend('chat_message_history_duration', true);
const errorRate = new Rate('errors');

export const options = {
  scenarios: {
    // 점진적 증가 → 400 CCU 피크
    chat_400ccu: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '1m', target: 100 },   // warm up
        { duration: '2m', target: 400 },   // ramp to peak
        { duration: '3m', target: 400 },   // sustain peak
        { duration: '1m', target: 200 },   // cool down
        { duration: '30s', target: 0 },    // ramp down
      ],
    },
  },
  thresholds: {
    chat_message_send_duration: ['p(95)<500'],  // 400 CCU에서 p95 < 500ms
    chat_message_history_duration: ['p(95)<500'],
    errors: ['rate<0.10'],  // 10% 미만
    http_req_duration: ['p(99)<2000'],  // p99 < 2s
  },
};

function login() {
  const res = http.post(
    `${BASE_URL}/api/login`,
    JSON.stringify({
      email: 'student@likelion.org',
      password: 'password123',
    }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  return res.cookies;
}

export function setup() {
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
    JSON.stringify({ content: `Load test VU${__VU} iter${__ITER}` }),
    params,
  );
  messageSendDuration.add(Date.now() - sendStart);
  check(sendRes, { 'sent 201': (r) => r.status === 201 }) || errorRate.add(1);

  sleep(Math.random() * 2 + 1); // 1~3초 랜덤 대기

  // 2. 히스토리 조회
  const histStart = Date.now();
  const histRes = http.get(
    `${BASE_URL}/api/v1/channels/${CHANNEL_ID}/messages?limit=50`,
    params,
  );
  messageHistoryDuration.add(Date.now() - histStart);
  check(histRes, { 'history 200': (r) => r.status === 200 }) || errorRate.add(1);

  sleep(Math.random() * 3 + 2); // 2~5초 랜덤 대기
}
