# 라운지 부하 테스트 봇 운영 가이드

라운지(또는 강의) 룸에 N명의 시뮬레이션 봇을 투입해 LiveKit + 우리 라운지 코드 부하 테스트를 수행한다. 봇은 운영 OCI 서버(`ubuntu@152.70.246.166`)에서 실행되며, internal LiveKit URL로 직접 연결한다 (mac 업스트림 회선 우회).

## 위치

- **운영 서버**: `ubuntu@152.70.246.166:~/lounge-bot/`
- **봇 코드**: `~/lounge-bot/bot.mjs` (Node 20, ESM)
- **로그**: `/tmp/lounge-bot.log`

## 의존성 (이미 설치됨)

| 패키지 | 용도 |
|---|---|
| `@roamhq/wrtc` | Node에서 WebRTC RTCPeerConnection |
| `livekit-client` | LiveKit Room/Track API |
| `livekit-server-sdk` | AccessToken 발급 |
| `ws` | WebSocket polyfill |

Node 20은 nvm으로 설치되어 있음.

## 봇 동작 요약

- 봇 N명을 100ms 간격으로 LiveKit room에 연결
- 각 봇은 64x48 5fps 색상 회전 패턴 video를 publish (시각적으로 살아있는 모습)
- 매 2초마다 ±30px walk position을 lounge:position dataChannel로 broadcast
- audio는 publish 안 함 (spatial audio 부담 진단 시 추가 가능)
- DURATION_MIN 분 후 자동 disconnect

## 봇 투입 (라운지)

```bash
ssh ubuntu@152.70.246.166 'export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; cd ~/lounge-bot && nohup env \
  LIVEKIT_URL="ws://10.0.1.188:7880" \
  LIVEKIT_API_KEY="campfire_d5171ce627014801" \
  LIVEKIT_API_SECRET="xo5EJ3Qvq69d5TXSZmth2RQU917ykMsZFotAr3UwcI" \
  ROOM="class-cls-backend-5-lounge" \
  NUM_BOTS=50 \
  DURATION_MIN=30 \
  node bot.mjs > /tmp/lounge-bot.log 2>&1 &'
```

### 매개변수

| 환경 변수 | 값 |
|---|---|
| `LIVEKIT_URL` | `ws://10.0.1.188:7880` (운영 내부 IP, wss 아님) |
| `LIVEKIT_API_KEY` | `campfire_d5171ce627014801` (운영 .env와 동일) |
| `LIVEKIT_API_SECRET` | `xo5EJ3Qvq69d5TXSZmth2RQU917ykMsZFotAr3UwcI` |
| `ROOM` | 룸명 |
| `NUM_BOTS` | 투입할 봇 수 (50, 80, 100 등) |
| `DURATION_MIN` | 분 단위 자동 종료 (보통 30) |

### 룸명 규칙

| 시나리오 | 룸명 예시 |
|---|---|
| 라운지 | `class-cls-backend-5-lounge` |
| 강의 | `class-cls-backend-5` (suffix 없음) |
| 음성 채널 | `voice-{channelId}` |

운영 클래스 ID는 prisma 또는 admin DB에서 확인. 테스트용은 `cls-backend-5` 사용.

## 봇 connect 확인

```bash
ssh ubuntu@152.70.246.166 'pgrep -af "node bot.mjs"'
# → bash + node 프로세스 2개 출력되면 실행 중

ssh ubuntu@152.70.246.166 'tail -5 /tmp/lounge-bot.log'
# → "connected 50/50 bots (video+audio+data publishing)" 라인 보이면 모두 connect 성공
```

또는 polling으로 connect 대기:

```bash
ssh ubuntu@152.70.246.166 'until grep -q "connected ${NUM_BOTS}/${NUM_BOTS} bots" /tmp/lounge-bot.log 2>/dev/null; do sleep 3; done && tail -3 /tmp/lounge-bot.log'
```

100ms 간격 connect라 50개 ≈ 5초, 100개 ≈ 10초 + buffer.

## 봇 종료

```bash
ssh ubuntu@152.70.246.166 'pkill -f "node bot.mjs"'
```

DURATION_MIN 분 만료 시 자동 종료되므로 명시적 종료는 보통 불필요. 다른 룸으로 옮기거나 N 변경 시 종료 후 재spawn.

## 일반 시나리오

### 1. 50명 라운지 부하 테스트

```bash
ssh ubuntu@152.70.246.166 'export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; cd ~/lounge-bot && nohup env LIVEKIT_URL="ws://10.0.1.188:7880" LIVEKIT_API_KEY="campfire_d5171ce627014801" LIVEKIT_API_SECRET="xo5EJ3Qvq69d5TXSZmth2RQU917ykMsZFotAr3UwcI" ROOM="class-cls-backend-5-lounge" NUM_BOTS=50 DURATION_MIN=30 node bot.mjs > /tmp/lounge-bot.log 2>&1 &'
```

### 2. 80명 강의 부하 테스트

```bash
ssh ubuntu@152.70.246.166 'export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; cd ~/lounge-bot && nohup env LIVEKIT_URL="ws://10.0.1.188:7880" LIVEKIT_API_KEY="campfire_d5171ce627014801" LIVEKIT_API_SECRET="xo5EJ3Qvq69d5TXSZmth2RQU917ykMsZFotAr3UwcI" ROOM="class-cls-backend-5" NUM_BOTS=80 DURATION_MIN=30 node bot.mjs > /tmp/lounge-bot.log 2>&1 &'
```

### 3. 진행 중 봇 stop 후 다른 룸으로 이동

```bash
# 1. 정지
ssh ubuntu@152.70.246.166 'pkill -f "node bot.mjs" 2>/dev/null; sleep 3'

# 2. 새 룸으로 다시 spawn (ROOM 값만 변경)
ssh ubuntu@152.70.246.166 'export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; cd ~/lounge-bot && nohup env LIVEKIT_URL="ws://10.0.1.188:7880" LIVEKIT_API_KEY="campfire_d5171ce627014801" LIVEKIT_API_SECRET="xo5EJ3Qvq69d5TXSZmth2RQU917ykMsZFotAr3UwcI" ROOM="<새 룸명>" NUM_BOTS=50 DURATION_MIN=30 node bot.mjs > /tmp/lounge-bot.log 2>&1 &'
```

## 검증 / 디버깅

| 확인 | 명령 |
|---|---|
| 봇 프로세스 확인 | `ssh ubuntu@152.70.246.166 'pgrep -af "node bot.mjs"'` |
| 봇 로그 끝 부분 | `ssh ubuntu@152.70.246.166 'tail -20 /tmp/lounge-bot.log'` |
| 로그 실시간 모니터 | `ssh ubuntu@152.70.246.166 'tail -f /tmp/lounge-bot.log'` |
| LiveKit room 참가자 수 (server-side) | nginx 통한 LiveKit API 또는 `docker logs campfire-livekit` (별 호스트면 ssh) |
| 봇 종료 후 정리 | `ssh ubuntu@152.70.246.166 'pkill -f "node bot.mjs"'` |

## 주의 사항

- **로컬 mac에서 봇 실행 X**. 50봇 video upload가 가정 회선 업스트림(~50 Mbps)을 초과해 봇·웹 모두 disconnect cascade 발생함. 반드시 운영 서버에서 internal IP로 실행.
- **운영 서비스 중일 때 봇 투입은 실제 사용자에게 영향**. 실 강의/라운지 운영 시간 외에 진행.
- **봇 video는 매우 작음 (64x48 5fps)** — 실 사용자 1080p 60fps 대비 1/300 수준. video stream 수 분포 테스트엔 OK이나 실제 bandwidth 부하는 다름.
- **봇 audio publish 없음** — spatial audio 부담 진단 시 `bot.mjs` 수정 필요 (`audioTimer` 활성).
- **봇 metadata**: `loungeRole: student`, `loungeCharacter: random`, `loungeColorHue: random`. 권한 변경하려면 metadata 수정.

## 인프라 참조

- 운영 서버: OCI Ampere, 2 vCPU, 11 GB RAM
- LiveKit 내부 IP: `10.0.1.188:7880`
- LiveKit 외부 URL (브라우저용): `wss://152.70.246.166/livekit/`
- 봇은 내부 IP 직접 사용해 nginx 우회 → 운영 nginx 부하 없음
