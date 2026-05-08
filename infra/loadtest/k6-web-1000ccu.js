// 시나리오 F — web 1000 동접 socket.io + 채팅 메시지 (5분)
//
// 실행: k6 run k6-web-1000ccu.js
// 환경: WEB_URL (default https://152.70.246.166)
//
// k6는 socket.io WebSocket native 지원 안 함 — 직접 ws 사용.
// 메시지 형식은 socket.io 4.x engine.io 프로토콜.
//
// 본 스크립트는 단순 connect + ping/pong 부하만 시뮬. 인증된 메시지 전송은 별 spec.

import ws from 'k6/ws';
import { check } from 'k6';

const WEB_URL = __ENV.WEB_URL || 'https://152.70.246.166';
// http(s):// → ws(s)://
const WS_URL = WEB_URL.replace(/^http/, 'ws') + '/socket.io/?EIO=4&transport=websocket';

export const options = {
  insecureSkipTLSVerify: true,  // self-signed cert
  stages: [
    { duration: '30s', target: 100 },   // ramp-up 100 동접
    { duration: '1m', target: 500 },    // 500 동접
    { duration: '2m', target: 1000 },   // 1000 동접 peak
    { duration: '1m', target: 1000 },   // hold
    { duration: '30s', target: 0 },     // ramp-down
  ],
  thresholds: {
    ws_connecting: ['p(95)<1000'],  // p95 connect time < 1s
    ws_session_duration: ['p(95)>4000'],  // p95 session >= 4s
  },
};

export default function () {
  const res = ws.connect(WS_URL, {}, function (socket) {
    socket.on('open', () => {
      // engine.io v4 namespace connect
      socket.send('40');  // 4=message, 0=connect
    });

    socket.on('message', (msg) => {
      // engine.io ping/pong
      if (msg === '2') socket.send('3');  // 2=ping, 3=pong
    });

    socket.setTimeout(() => socket.close(), 5000);  // 5s session
  });

  check(res, { 'connect 101': (r) => r && r.status === 101 });
}
