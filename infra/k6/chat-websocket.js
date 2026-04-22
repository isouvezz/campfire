/**
 * k6 부하 테스트: Socket.io 실시간 채팅
 *
 * 시나리오: 50명의 사용자가 WebSocket으로 동시 메시지 전송
 *
 * 실행:
 *   k6 run --env API_URL=http://localhost:3001 --env WEB_URL=http://localhost:3000 infra/k6/chat-websocket.js
 *
 * 참고: k6는 Socket.io 프로토콜을 네이티브 지원하지 않으므로
 *       WebSocket handshake 레벨에서 테스트합니다.
 *       정확한 Socket.io 부하 테스트는 artillery 등 별도 도구 권장.
 */
import ws from 'k6/ws';
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const API_URL = __ENV.API_URL || 'http://localhost:3001';
const WEB_URL = __ENV.WEB_URL || 'http://localhost:3000';

const wsConnectionDuration = new Trend('ws_connection_duration', true);
const errorRate = new Rate('errors');

export const options = {
  scenarios: {
    websocket_load: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '20s', target: 10 },
        { duration: '1m', target: 50 },
        { duration: '30s', target: 50 },
        { duration: '20s', target: 0 },
      ],
    },
  },
  thresholds: {
    ws_connection_duration: ['p(95)<3000'], // 연결 < 3s
    errors: ['rate<0.10'],
  },
};

function getSocketToken() {
  // 먼저 로그인
  http.post(
    `${WEB_URL}/api/auth/callback/credentials`,
    JSON.stringify({
      email: 'student@likelion.org',
      password: 'password123',
    }),
    {
      headers: { 'Content-Type': 'application/json' },
      redirects: 0,
    },
  );

  // 소켓 토큰 발급
  const tokenRes = http.get(`${WEB_URL}/api/socket-token`);
  try {
    return JSON.parse(tokenRes.body).token;
  } catch {
    return null;
  }
}

export default function () {
  const token = getSocketToken();
  if (!token) {
    errorRate.add(1);
    return;
  }

  const wsUrl = API_URL.replace('http', 'ws');
  const connectStart = Date.now();

  const res = ws.connect(
    `${wsUrl}/socket.io/?EIO=4&transport=websocket&token=${token}`,
    {},
    function (socket) {
      wsConnectionDuration.add(Date.now() - connectStart);

      socket.on('open', () => {
        // Socket.io handshake
        socket.send('40');
      });

      socket.on('message', (msg) => {
        // Socket.io 연결 확인
        if (msg.startsWith('40')) {
          check(msg, {
            'socket.io connected': () => true,
          });
        }
      });

      // 30초 연결 유지 후 종료
      sleep(30);
      socket.close();
    },
  );

  check(res, {
    'ws status 101': (r) => r && r.status === 101,
  }) || errorRate.add(1);
}
