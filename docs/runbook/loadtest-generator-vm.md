# 부하 테스트 외부 Generator VM 셋업 가이드

> **목적**: 운영 인프라(web-1, livekit-1)와 분리된 외부 호스트에서 `lk perf load-test`를 실행해 livekit-1 capacity를 정확히 측정한다.
>
> **왜 외부?** Sprint 3 follow-up — generator를 web-1/livekit-1과 같이 돌리면 client 부하가 server CPU 측정에 섞여 부정확. (`docs/loadtest-results-2026-05-08.md` §Follow-up 참조)

---

## 사양 결정

| 항목 | 권장 |
|---|---|
| **인스턴스** | OCI **VM.Standard.A1.Flex** (ARM, Always Free) |
| **OCPU / RAM** | 4 OCPU / 24 GB (Always Free 합산 한도 내) |
| **OS** | Ubuntu 22.04 |
| **부팅 볼륨** | 50 GB (기본 Always Free 한도) |
| **리전** | livekit-1과 동일 리전 (us-ashburn-1) — 내부 VCN 통신 시 egress 비용 0 |
| **네트워크** | 새 VCN 또는 운영 VCN에 추가 subnet. Public IP 부여. |

**왜 ARM A1.Flex?**
- OCI Always Free → 비용 0
- 4 OCPU/24 GB로 1000 publisher 시뮬 충분
- `lk` CLI ARM64 바이너리 공식 제공

**왜 운영 VCN과 분리?** 부하 generator는 운영 측정 대상에 어떤 사이드이펙트도 주면 안 됨 (NAT 공유 등). 별 VCN 권장.

---

## 1. OCI 인스턴스 프로비저닝

1. OCI Console → Compute → Instances → **Create instance**
2. 이름: `instance-loadtest-generator-1`
3. Image: **Canonical Ubuntu 22.04 (ARM)**
4. Shape: **VM.Standard.A1.Flex**, OCPU 4 / RAM 24 GB
5. Networking: 새 VCN `vcn-loadtest` 또는 기존 운영 VCN에 신규 subnet
6. SSH 키: 본인 공개키 업로드
7. 부팅 볼륨: 50 GB
8. Create

생성 후 public IP 확인 → `LOADGEN_IP` 환경변수로 저장.

---

## 2. 인스턴스 기본 셋업

```bash
ssh ubuntu@$LOADGEN_IP

# 필수 패키지
sudo apt update && sudo apt install -y curl wget unzip jq htop iftop

# file descriptor 한도 (1000+ connection 필수)
sudo tee -a /etc/security/limits.conf <<EOF
* soft nofile 65535
* hard nofile 65535
EOF

# 즉시 적용 (재로그인 또는)
ulimit -n 65535

# 확인
ulimit -n  # → 65535
```

---

## 3. lk CLI 설치 (LiveKit 부하 생성기)

```bash
# ARM64 바이너리 다운로드 (운영과 동일 v2.16+ 권장)
LK_VERSION="2.16.3"
wget "https://github.com/livekit/livekit-cli/releases/download/v${LK_VERSION}/lk_${LK_VERSION}_linux_arm64.tar.gz"
tar -xzf "lk_${LK_VERSION}_linux_arm64.tar.gz"
sudo mv lk /usr/local/bin/
sudo chmod +x /usr/local/bin/lk

# 확인
lk --version
lk perf load-test --help | head -20
```

---

## 4. 자격 증명 (`.env.loadtest`)

운영 LiveKit API key/secret 확보 후 generator에 복사:

```bash
# 본인 mac → 운영 web-1 .env 조회 (관리자 본인 SSH로)
ssh ubuntu@152.70.246.166 'grep "LIVEKIT_API_KEY\|LIVEKIT_API_SECRET" /opt/campfire/.env'

# generator VM에 .env.loadtest 작성
ssh ubuntu@$LOADGEN_IP 'cat > ~/loadtest/.env.loadtest <<EOF
LIVEKIT_URL=wss://152.70.246.166/livekit/
LIVEKIT_API_KEY=campfire_xxxxxxxx
LIVEKIT_API_SECRET=xxxxxxxxxxxxxxxxxxxxxxxx
WEB_URL=https://152.70.246.166
GRAFANA_URL=https://152.70.246.166/grafana
# GRAFANA_API_TOKEN= (선택 — annotation 자동 마킹용)
EOF
chmod 600 ~/loadtest/.env.loadtest'
```

⚠️ `.env.loadtest`는 절대 git에 올리지 말 것. `chmod 600` 필수.

---

## 5. 부하 스크립트 복사

```bash
# 본인 mac
scp -r /Users/likelion/Desktop/campfire/infra/loadtest/ \
       ubuntu@$LOADGEN_IP:~/loadtest/scripts/
```

스크립트는 `~/loadtest/scripts/livekit-load-*.sh`. `.env.loadtest`는 그 상위 디렉토리(`~/loadtest/.env.loadtest`).

스크립트가 같은 디렉토리에서 `.env.loadtest`를 source하므로 둘을 같은 위치로 정렬:

```bash
ssh ubuntu@$LOADGEN_IP 'mv ~/loadtest/scripts/* ~/loadtest/ && rmdir ~/loadtest/scripts'
```

---

## 6. 연결성 사전 검증

본격 부하 테스트 전에 generator → LiveKit 연결 가능한지 1명으로 dry-run:

```bash
ssh ubuntu@$LOADGEN_IP 'cd ~/loadtest && source .env.loadtest && \
  lk perf load-test \
    --url $LIVEKIT_URL \
    --api-key $LIVEKIT_API_KEY \
    --api-secret $LIVEKIT_API_SECRET \
    --room dryrun-test \
    --video-publishers 1 \
    --subscribers 0 \
    --duration 30s'
```

성공 조건:
- "connected" 메시지
- 30초 후 정상 종료
- 에러/timeout 없음

실패 시 점검:
- LiveKit URL TLS 인증서 (self-signed 시 `--insecure` 옵션)
- API key/secret 일치
- 방화벽 (UDP 7882, TCP 7881 outbound 허용 필요)

---

## 7. 사전 점검 체크리스트

본격 1시간 부하 테스트 전 확인:

- [ ] generator VM `ulimit -n` ≥ 65535
- [ ] `lk --version` ≥ 2.16.3
- [ ] `.env.loadtest`에 운영 API key/secret 정확히 입력
- [ ] dry-run (publisher 1) 성공
- [ ] 운영 LiveKit 메트릭 그라파나 패널 정상 표시 (Active Rooms, Participants, CPU)
- [ ] **운영 DB에 loadtest-1 ~ loadtest-N 클래스 + 본인 enrollment 등록 완료** (`pnpm tsx prisma/seed-loadtest-classes.ts`)
- [ ] 브라우저에서 https://<host>/c/loadtest-1/video 접근 시 정상 페이지 로드
- [ ] generator VM 자체 모니터링 준비 (`htop`, `iftop` 별도 SSH 세션)

---

## 8. 부하 실행 예시

```bash
ssh ubuntu@$LOADGEN_IP 'cd ~/loadtest && \
  nohup ./livekit-load-e-Nx50p.sh 10 1h > run-10x50-1h.log 2>&1 &'

# 실시간 진행 확인
ssh ubuntu@$LOADGEN_IP 'tail -f ~/loadtest/run-10x50-1h.log'

# generator VM 자체 자원 모니터링 (별 세션)
ssh ubuntu@$LOADGEN_IP 'htop'
```

운영자(본인)는 동시에:
- `https://152.70.246.166/grafana/d/livekit-cluster` 시간 범위 "Last 1 hour"
- `https://152.70.246.166/c/loadtest-N/video` 탭 순회 시각 확인

---

## 9. 정리/종료

부하 종료 후 generator VM은 유지 (다음 테스트 재사용). 비용 0이므로 굳이 terminate 안 해도 됨.

만약 한동안 안 쓸 거면:
```bash
# 인스턴스 STOPPED 상태로 (storage 0.5 OCPU 비용만, 사실상 0)
oci compute instance action --instance-id <ocid> --action STOP
```

---

## 10. 트러블슈팅

| 증상 | 원인/조치 |
|---|---|
| `too many open files` | `ulimit -n` 미설정. 재로그인 또는 `ulimit -n 65535` |
| LiveKit "connection refused" | UDP 7882 outbound 방화벽 확인 |
| `lk` 시 TLS 에러 (self-signed) | `--insecure` 또는 운영 cert chain 신뢰 추가 |
| dry-run은 OK인데 50명+ 시 일부 fail | `--num-per-second` 낮춰 ramp 천천히 (예: 5) |
| generator VM CPU 80%+ | A1.Flex OCPU 추가 또는 generator 분산 (2대) |
| Grafana 메트릭 안 보임 | Prometheus job 'livekit' UP 확인, 메트릭명 verify |

---

## 11. 사양 한도 추정 (참고)

A1.Flex 4 OCPU/24 GB 1대 기준:

| 시뮬 부하 | 자원 사용 추정 | 판정 |
|---|---|---|
| publisher 100명 | RAM 1~2 GB / CPU 20% | ✅ 매우 여유 |
| publisher 500명 | RAM 5~10 GB / CPU 50% | ✅ 안전 |
| publisher 1000명 | RAM 10~20 GB / CPU 70~80% | ⚠️ 빠듯하지만 가능 |
| publisher 1500명+ | RAM 24 GB 초과 가능 | ❌ 2대 분산 필요 |

→ 1000 publisher까지는 **1대로 충분**, 그 이상이면 generator 2대로 부하 분산.

---

*최종 갱신: 2026-05-20*
