# loadtest-agent

Generator VM에 배포되는 HTTP daemon. Admin이 부하 테스트 job을 fork·관리.

## 로컬 개발

```bash
cd infra/loadtest/agent
node --test test/   # 단위 테스트
```

## VM 배포 (수동, 한 번)

### 1. Node 20 설치

```bash
ssh ubuntu@<BOT_IP>
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.0/install.sh | bash
source ~/.nvm/nvm.sh
nvm install 20
nvm alias default 20
node -v  # v20.x

# Create stable symlink for systemd to use (survives Node minor upgrades)
sudo ln -sf "$(which node)" /usr/local/bin/node-loadtest
ls -l /usr/local/bin/node-loadtest  # → /home/ubuntu/.nvm/versions/node/vXX.YY.Z/bin/node
```

### 2. agent 코드 복사

본인 mac에서:
```bash
scp -r infra/loadtest/agent ubuntu@<BOT_IP>:/home/ubuntu/loadtest/
```

### 3. `.env.loadtest-agent` 작성 (각 봇마다)

```bash
ssh ubuntu@<BOT_IP> 'cat > /home/ubuntu/loadtest/.env.loadtest-agent <<EOF
BOT_ID=loadtest-1
PORT=8080
CAPACITY_MAX=350
AGENT_SECRET=<24-byte hex, 4대 모두 동일>
LIVEKIT_URL=wss://152.70.246.166/livekit/
LIVEKIT_API_KEY=campfire_xxx
LIVEKIT_API_SECRET=xxx
LK_BIN=/usr/local/bin/lk
LOG_DIR=/home/ubuntu/loadtest/logs
EOF
chmod 600 /home/ubuntu/loadtest/.env.loadtest-agent'
```

### 4. systemd 설치 + 시작

```bash
ssh ubuntu@<BOT_IP> 'sudo cp /home/ubuntu/loadtest/agent/systemd/loadtest-agent.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now loadtest-agent
sudo systemctl status loadtest-agent'
```

### 5. 헬스 체크

```bash
curl -H "Authorization: Bearer <AGENT_SECRET>" http://<BOT_IP>:8080/status
# → {"botId":"loadtest-1","capacityMax":350,"remainingCapacity":350,"runningJobs":[]}
```

### 6. 방화벽 / OCI Security List

봇 → web-1 외부 인입 8080은 단기엔 0.0.0.0/0 + bearer token. 향후 web-1 source IP만 허용 (design doc §15).

## API

| 메서드 | 경로 | 동작 |
|---|---|---|
| GET | `/status` | botId, capacityMax, remainingCapacity, runningJobs |
| POST | `/jobs` | `{id, roomName, publisherCount, videoEnabled, durationSec}` |
| DELETE | `/jobs/:id` | SIGTERM (+5s 후 SIGKILL) |
| GET | `/jobs/:id/log?tail=200` | 로그 마지막 N줄 (text/plain) |

모든 호출에 `Authorization: Bearer <AGENT_SECRET>` 필요.
