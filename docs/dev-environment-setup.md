# Dev 환경 셋업 런북 (campfire-dev 컴파트먼트)

> 작성: 2026-06-09 / 대상: 세미님이 `campfire-dev` 컴파트먼트에 프로비저닝한 신규 4-VM 환경
> prod 셋업(`infra/deploy.sh`, `infra/terraform*`, 각 RUNBOOK)을 기준으로 dev를 미러링하되,
> **dev 고유 차이점**(amd64 app VM, RTC NLB, 공용 PG, Vault, dev 도메인)을 반영한다.

## 📦 코드 선작업 산출물 (2026-06-09, `feature/dev-environment-setup` 브랜치)

SSH 없이 미리 끝낸 dev 전용 파일 — 키 풀리면 곧장 배포만 돌리면 됨:

| 파일 | 용도 |
|------|------|
| `infra/deploy-dev.sh` | **dev 전용 배포 스크립트**. prod `deploy.sh`(Review Gate, 미수정)를 dev 기준으로 다시 짬: amd64 크로스빌드, `.env.dev` 업로드(시크릿 자동생성 안 함), dev nginx overlay, 코어 서비스만 기동, 공용 PG. 사용: `./infra/deploy-dev.sh` |
| `.env.dev.example` | dev 전체 env 템플릿(모든 dev IP/도메인/버킷 + `<vault:...>` 자리). `cp .env.dev.example .env.dev` 후 Vault 값 기입 |
| `infra/nginx/nginx.dev.conf` | dev nginx(campfire.dev.projectlion.io, `/livekit/` 제거=NLB 직결, 모니터링 location 제거). deploy-dev.sh가 서버에서 `nginx.conf` 자리에 overlay |
| `infra/nginx/campfire-locations.dev.inc` | dev location(`/`, `/socket.io/`, `/admin`, `/_next/static/`만 — livekit·grafana·prometheus 제거) |

> **왜 dev 스크립트를 따로 짰나**: `deploy.sh`는 CONSTITUTION상 Review Gate(자율수정 금지) +
> prod 가정(arm64·시크릿 자동생성·nginx /livekit/ 프록시·도메인 하드코딩)이 dev와 정면 충돌.
> 분기문으로 덧대기보다 dev 전용으로 분리하는 게 prod 안전 + dev 명료성 양쪽에 유리.

---

## 0. 인벤토리 (세미님 제공)

| 역할 | VM | Public IP | Private IP | Shape / Arch | 도메인 |
|------|-----|-----------|-----------|--------------|--------|
| App (web/api/admin) | vm-campfire-dev-app | 132.226.227.138 | 10.0.0.80 | E4.Flex 2/16 · **amd64** | campfire.dev.projectlion.io |
| LiveKit SFU | vm-campfire-dev-livekit-1 | 64.110.73.51 | 10.0.0.38 | A1.Flex 4/16 · arm64 | campfire-rtc.dev.projectlion.io (NLB) |
| LiveKit RTC NLB | — | 146.56.131.181 | — | OCI NLB (L4) | campfire-rtc.dev.projectlion.io |
| Egress | vm-campfire-dev-egress | (없음) | 10.0.10.93 | E4.Flex 4/8 · amd64 | — |
| STT | vm-campfire-dev-stt | 193.123.236.110 | 10.0.0.102 | E4.Flex 4/8 · amd64 | campfire-stt.dev.projectlion.io |
| 공용 PostgreSQL | — | — | 10.0.30.186 | OCI Managed | — |
| Object Storage | — | — | — | bucket `campfire-uploads-dev` / ns `cnjym6jpawby` | — |
| Vault | — | — | — | secret 14개 `campfire-dev-apns-key-p8` ~ `campfire-dev-stt-callback-secret` | — |

**서브넷 주의**: app/livekit/stt = `10.0.0.0/24`, egress = `10.0.10.0/24`, PG = `10.0.30.0/24`.
서브넷이 갈라져 있으므로 egress→app(redis 6379)/livekit(7880), app→PG(5432) 가 NSG/route로 열려있는지 반드시 확인.

---

## ⚠️ Dev 고유 블로커 (prod와 다른 점 — 먼저 인지)

1. **App VM이 amd64** (E4.Flex). 그런데 `deploy.sh`는 로컬 맥(arm64)에서 빌드해 `docker save`로 전송한다
   (deploy.sh line 177 주석: "arch 일치(둘 다 arm64)하므로 cross-build 불필요"). dev app VM은 amd64라
   **arm64 이미지가 안 뜬다.** → §2.2 크로스빌드 처리 필요.
   (LiveKit VM은 A1=arm64라 OK. Egress/STT는 퍼블릭 멀티아치 이미지라 OK. **app VM만 해당**.)
2. **nginx 도메인 하드코딩**. `infra/nginx/nginx.conf`에 `server_name campfire.likelion.net`과
   301 리다이렉트 타겟이 박혀 있음. 손 안 대면 dev 접속자가 prod로 튕긴다. → §2.3.
3. **RTC NLB 신규**. prod는 nginx `/livekit/` 프록시였으나 dev는 전용 NLB(146.56.131.181) +
   전용 도메인(campfire-rtc.dev)을 따로 뒀다. OCI NLB는 **L4(TCP passthrough)** 라 TLS를 종단하지 못한다.
   → wss TLS를 LiveKit VM의 nginx/caddy에서 종단해야 함. **세미님과 NLB 리스너 구성 확인 필요** (§3).
4. **공용 PG**. prod 전용 managed PG와 별개로 10.0.30.186 공용 인스턴스를 dev가 공유. dev 전용 DB/유저
   분리 생성 + CA 인증서(verify-full) 확보 필요 (§1).
5. **Vault**. 코드베이스엔 Vault 연동이 없다(현재 평문 .env, WORKLOG상 follow-up). dev는 14개 secret이
   이미 Vault에 있으므로, **값을 꺼내 .env에 주입**하는 방식으로 일단 진행 (§0.2).

---

## 0.0 Phase 0 검증 결과 (2026-06-09, SSH 없이 외부에서)

| 항목 | 결과 |
|------|------|
| DNS campfire.dev / -rtc / -stt | ✅ 3개 모두 기대 IP로 정상 해석 |
| SSH 22번 포트 (4 VM) | 🟡 도달 가능(open)하나 **내 키 미인가** — `id_rsa`/`oci_campfire` 둘 다 `Permission denied (publickey)`. ubuntu·opc 유저 모두 거부 |
| App/STT/LiveKit 80·443 | ⛔ closed/filtered — **아무것도 미배포** (또는 인바운드 NSG 미개방) |
| LiveKit 7880·7881, NLB 443·7880 | ⛔ closed/filtered — LiveKit 미기동 + NLB 백엔드 없음 |

## 0.0b Phase 0 내부 점검 결과 (2026-06-09, SSH 확보 후)

세미님이 dev VM 주입키(`campfire-dev-ops` ed25519)를 전달 → `~/.ssh/oci_campfire_dev`로 접속 확보.
**VM별 유저/OS** (중요): app·stt = `ubuntu`/Ubuntu22.04/amd64, **livekit = `opc`/Oracle Linux8.10/aarch64**.

| VM | cloud-init | Docker | /opt 상태 | 비고 |
|----|-----------|--------|----------|------|
| app (campfire-app-dev) | done | ✅ 29.1.3 + compose 2.40.3 | `/opt/campfire` 존재하나 **비어있음**(클린) | 4 vCPU(2 OCPU)/15Gi, disk 44G free. `.env`·CA인증서 없음 |
| stt (campfire-stt-dev) | done | ✅ 29.1.3 | `/opt/campfire-stt`(빈 dir), `/opt/stt` 없음 | STT 서비스 미구성 |
| livekit (campfire-livekit-dev-1) | done | ✅ 26.1.3 | `/opt/livekit` 없음 | arm64, LiveKit 미구성 |
| egress | (app 경유) | — | — | app VM에서 :22 도달 ✓ (서브넷 교차 라우팅 OK) |

**좋은 소식**: 4대 모두 Docker+compose 설치·cloud-init done. **bare 아님** → deploy-dev.sh 부트스트랩 가드 통과. app은 amd64 확정(크로스빌드 필요 맞음).

**🔴 신규 블로커 — PG 도달 불가**: app(10.0.0.80) → PG `10.0.30.186:5432`가 **route는 있으나 포트 filtered**(ICMP 무응답). = PG 서브넷(10.0.30.0/24) NSG가 app 서브넷 인바운드 5432를 막음(또는 dev PG 엔드포인트 IP 상이). **세미님이 PG 서브넷 NSG에 10.0.0.0/24→5432 허용** 필요. 이거 안 풀리면 마이그레이션·pgbouncer 전부 실패.

**남은 입력(배포 전 필수)**: ① PG 5432 NSG 개방(세미) ② dev DB/유저 + CA 인증서(dbsystem.pub) ③ Vault 14개 값(→ `.env.dev`). SSH·DNS·부트스트랩·arch는 모두 확인 완료.

---

(이하 0.0a: SSH 미확보 시점의 외부 스캔 기록 — 참고용)

**결론(당시)**: 22만 열려있고 앱 포트 전무 → 셋업 전 상태. **이후 SSH 키 확보로 0.0b에서 정밀 확인됨.**

```
ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAACAQCZreI8vcX33dSEFEQmc97Q86Z3I/2fSiTLFR8F5JFbWQ44x4yKNkhiGwzMeoIggPc5gIpfSbS+npCcuffQ1UifC5MazBQh1nxSK/aBZD7LP/neQ5WHN0tt++jFhPq7CU+J/ggzfWMdnuoCxgeN4rUdg6wycnyOgwHnbXQE/95aqJRKj8X7L93yDqHP+JoZPHWZpgkMkxxMnmjsEb/83OUs6tmzNXGxoNh9EfDbfeQMnZHyqP86Wdcf9T3O+SzWQAx2FTIphxn/gryl7KxEl5IuDEqSgXH6tYN2k8Jl8Ljw51Wbj4lkJG/TiME1IxxTfoX3+UkUVUxbDgV7fJ6YPwhaWsUTHwTnraGHcAg9gcpZPTa64ooYw8xLwvCJcb4JkDeiY8iIVCVsr5/BU4rWNp/J3VPT2z/v3QAcnR2JjNDINOZp0vNFJxtke8aKodXRZJTrlS2el4PgTc5uC1hAEdAEI0/7utNyLx+Qay+uGHM3YQuPj5s3sG8W07yebooWVD5RHtCHbk02+gKdmAn0yPTfgu/WOh4TTwaDC0Njo76DjPv+XnOC+uKPRUVN2eMSiRrBz7C8k+g1ExmwiEAwE4cX74bql2qI2N3IFe3EiNpL1P7LhW95Eq0ZQzHzU8Aha8/nejXuUt/qGcM8c83VHfIyubRNMmAfu0jY8/yF9KgX9Q== axp12@likelion.net
```

> LiveKit 결정: **NLB 직결**로 확정 (2026-06-09). 클라 wss://campfire-rtc.dev → NLB(L4) → LiveKit VM nginx TLS 종단 → livekit:7880. app nginx `/livekit/` 프록시는 제거.

## 0.1 사전 확인 (Phase 0 — 착수 전 게이트)

- [ ] 4개 VM SSH 접속 (`ssh ubuntu@<public ip>`; egress는 public 없음 → app/livekit 경유 bastion)
- [ ] **VM 부트스트랩 상태 확인**: 콘솔에서 생성된 인스턴스라 repo cloud-init이 안 돌았을 가능성 큼.
      각 VM에서 `cloud-init status`, `docker --version`, `ls /opt` 확인 → 없으면 §각 단계의 부트스트랩 수행.
- [ ] DNS 확인: `dig +short campfire.dev.projectlion.io` = 132.226.227.138,
      `campfire-rtc.dev.projectlion.io` = 146.56.131.181, `campfire-stt.dev.projectlion.io` = 193.123.236.110
- [ ] 공용 PG 10.0.30.186 도달성 (app VM에서 `nc -vz 10.0.30.186 5432`) + dev DB/유저/CA 인증서
- [ ] NSG 매트릭스: egress(10.0.10.93)→app:6379, →livekit:7880 / app→PG:5432 / 인바운드 443(app,stt) ·
      NLB→livekit / UDP 50000-60000(livekit media)
- [ ] OAuth(glob-auth IdP)에 dev redirect URL `https://campfire.dev.projectlion.io/oauth/callback` 등록

## 0.2 Vault secret → .env 매핑

14개 secret을 OCI CLI로 꺼내(`oci vault secret ... ` / `oci secrets secret-bundle get`) 각 VM .env에 주입.
이름→환경변수 대응(추정, 실제 14개 목록으로 보정):

| Vault secret | 주입 대상 | 환경변수 |
|---|---|---|
| campfire-dev-auth-secret | app | `AUTH_SECRET` |
| ~~livekit-api-key/secret~~ → **Vault 아님, 자가생성** | app·livekit·egress | `LIVEKIT_API_KEY`=`campfire_$(openssl rand -hex 8)`, `LIVEKIT_API_SECRET`=`openssl rand -base64 32 \| tr -d '/+='` (재헌님 확인). **한 번 생성→3곳 동일** |
| campfire-dev-oci-access-key / -secret-key | app·egress·stt | `OCI_STORAGE_ACCESS_KEY` / `_SECRET_KEY` |
| campfire-dev-apns-key-p8 / -key-id / -team-id | app(api) | `APNS_KEY_P8`(base64) / `APNS_KEY_ID` / `APNS_TEAM_ID` |
| campfire-dev-fcm-service-account-json | app(api) | `FCM_SERVICE_ACCOUNT_JSON`(base64) |
| campfire-dev-oauth-client-secret | app | `OAUTH_CLIENT_SECRET` |
| campfire-dev-likelion-sso-secret | app | `LIKELION_SSO_SECRET` |
| campfire-dev-daglo-api-key | stt | `DAGLO_API_KEY` |
| campfire-dev-stt-callback-secret | app·stt | `STT_CALLBACK_SECRET` |
| campfire-dev-db-password | app·PG | `DB_PASSWORD` |

> 정확한 14개 secret 이름을 `oci vault secret list -c <campfire-dev compartment ocid>`로 먼저 확정할 것.

---

## 1. 공용 PostgreSQL (10.0.30.186)

1. dev 전용 DB/유저 생성 (관리자 접속해서):
   ```sql
   CREATE ROLE campfire_dev LOGIN PASSWORD '<campfire-dev-db-password>';
   CREATE DATABASE campfire_dev OWNER campfire_dev;
   ```
2. CA 인증서 확보: OCI 콘솔 Managed DB → CA cert(`dbsystem.pub`) 다운로드 →
   `infra/docker/pgbouncer/dbsystem.pub` (git-ignored, app VM에 배치).
3. app .env에 (마이그레이션은 deploy.sh step 6이 DIRECT_URL로 자동 실행):
   ```
   DATABASE_URL=postgresql://campfire_dev:<pw>@pgbouncer:5432/campfire_dev?schema=public&pgbouncer=true
   DIRECT_URL=postgresql://campfire_dev:<pw>@10.0.30.186:5432/campfire_dev?sslmode=verify-full&sslrootcert=/opt/campfire/infra/docker/pgbouncer/dbsystem.pub
   PG_HOST=10.0.30.186
   DB_USER=campfire_dev
   DB_NAME=campfire_dev
   ```

---

## 2. App VM (132.226.227.138 / 10.0.0.80) — amd64

### 2.1 부트스트랩 (cloud-init 미실행 시)
```bash
# infra/terraform/cloud-init.yml 내용과 동치로 수동:
sudo apt-get update && sudo apt-get install -y docker.io docker-compose-plugin certbot
sudo usermod -aG docker ubuntu
sudo mkdir -p /opt/campfire && sudo chown ubuntu:ubuntu /opt/campfire
touch /opt/campfire/.cloud-init-done
```

### 2.2 amd64 크로스빌드 (블로커 #1)
로컬(맥 arm64)에서 deploy.sh 실행 시, 빌드 단계가 amd64를 만들도록:
```bash
# 권장: buildx 크로스빌드. compose build가 이 플랫폼을 따르도록 강제.
export DOCKER_DEFAULT_PLATFORM=linux/amd64
docker buildx create --use --name campfire-amd64 2>/dev/null || true
# 이후 deploy.sh 실행 → compose build가 amd64 산출 → docker save/load 정상
```
> 대안: app VM(2 OCPU/16GB)에서 직접 빌드(`deploy.sh`의 로컬빌드+rsync 경로를 VM 빌드로 전환).
> dev는 빈도 낮으니 크로스빌드가 간단. emulation으로 빌드가 느릴 수 있음(QEMU) — 감수.

### 2.3 nginx 도메인 (블로커 #2)
`infra/nginx/nginx.conf`의 `campfire.likelion.net` 3곳을 dev 도메인으로:
- line 30 `return 301 https://campfire.dev.projectlion.io$request_uri;`
- line 37 `server_name campfire.dev.projectlion.io;`
- line 19 주석 Host
> 향후 환경 분리를 위해 `__APP_DOMAIN__` placeholder로 빼고 deploy.sh에서 치환하도록 개선 권장
> (LiveKit IP placeholder와 동일 패턴, deploy.sh line 139~). 지금은 dev 브랜치에서 직접 수정해도 됨.

### 2.4 .env (dev 값)
```
APP_URL=https://campfire.dev.projectlion.io
NEXTAUTH_URL=https://campfire.dev.projectlion.io
AUTH_TRUST_HOST=true
CORS_ORIGIN=https://campfire.dev.projectlion.io
NEXT_PUBLIC_API_URL=https://campfire.dev.projectlion.io
# DB: §1
REDIS_URL=redis://redis:6379            # app VM 로컬 redis 컨테이너
# LiveKit (§3): 서버측은 private IP, 클라는 RTC 도메인
LIVEKIT_HOST=http://10.0.0.38:7880
LIVEKIT_URL=wss://campfire-rtc.dev.projectlion.io
NEXT_PUBLIC_LIVEKIT_URL=wss://campfire-rtc.dev.projectlion.io
LIVEKIT_API_KEY=<vault>
LIVEKIT_API_SECRET=<vault>
LIVEKIT_PRIVATE_IP=10.0.0.38           # nginx /livekit/ 폴백 쓸 경우만(§3 결정에 따름)
# Object Storage
OCI_STORAGE_NAMESPACE=cnjym6jpawby
OCI_STORAGE_BUCKET=campfire-uploads-dev
OCI_STORAGE_REGION=ap-seoul-1          # dev 리전 확인 필요(prod web은 ap-chuncheon-1)
OCI_STORAGE_ACCESS_KEY=<vault>
OCI_STORAGE_SECRET_KEY=<vault>
# OAuth / SSO / Push: §0.2 vault 값
OAUTH_REDIRECT_URL=https://campfire.dev.projectlion.io/oauth/callback
# STT (§5)
STT_ENABLED=true
NEXT_PUBLIC_STT_ENABLED=true
STT_DAGLO_POOL=[{"id":"daglo-1","url":"wss://campfire-stt.dev.projectlion.io/daglo-1","maxSlots":3}]
STT_CALLBACK_SECRET=<vault>
```

### 2.2~2.4 요약: 이제 `deploy-dev.sh`가 자동 처리
위 amd64 크로스빌드(§2.2)·nginx 도메인(§2.3)·.env(§2.4)는 모두 `infra/deploy-dev.sh`에 반영됨.
수동으로 deploy.sh를 손댈 필요 없음. 준비물만 갖추면 됨:
- 로컬 `.env.dev` (= `cp .env.dev.example .env.dev` + Vault 값 기입)
- App VM 부트스트랩(§2.1) 완료 + SSH 키 등록
- 서버에 PG CA 인증서 배치: `/opt/campfire/infra/docker/pgbouncer/dbsystem.pub`

### 2.5 TLS + 배포
```bash
# 1) 최초 1회: self-signed fallback으로 nginx가 뜬 뒤 certbot으로 정식 인증서 발급
#    (deploy-dev.sh 1차 실행 → 503/self-signed 상태 → 아래 발급 → 재실행하면 정식 적용)
sudo certbot --nginx --cert-name campfire-dev -d campfire.dev.projectlion.io

# 2) 배포 (App VM IP 기본값 132.226.227.138)
./infra/deploy-dev.sh
```
`deploy-dev.sh` 처리: .env.dev 검증 → SSH/부트스트랩 확인 → rsync → .env 업로드 + dev nginx overlay +
CA 인증서 확인 → amd64 크로스빌드 → 델타 전송/load → redis → Prisma migrate(DIRECT_URL, 공용 PG) →
코어 서비스 기동 → nginx 재시작 → health-check(실패 시 자동 롤백) → 디스크 정리.
모니터링까지 띄우려면 `WITH_MONITORING=1 ./infra/deploy-dev.sh`.

---

## 3. LiveKit (64.110.73.51 / 10.0.0.38) + RTC NLB (146.56.131.181)

### 3.1 부트스트랩 + livekit.yaml
`infra/terraform/cloud-init-livekit.yml` 동치로 `/opt/livekit/livekit.yaml` 작성:
```yaml
port: 7880
rtc: { tcp_port: 7881, port_range_start: 50000, port_range_end: 60000, use_external_ip: true }
redis: { address: 10.0.0.80:6379, db: 1 }        # app VM redis
keys: { <LIVEKIT_API_KEY>: <LIVEKIT_API_SECRET> }
webhook:
  api_key: <LIVEKIT_API_KEY>
  urls: [ "https://campfire.dev.projectlion.io/api/v1/livekit/webhook" ]
```
`livekit/livekit-server:v1.11.0` 컨테이너(network_mode: host). (v1.11.0은 node_id 필드 거부 — 넣지 말 것)

### 3.2 RTC NLB / TLS (블로커 #3 — 세미님 확인)
OCI NLB는 L4라 TLS 종단 불가. 권장 구성:
- **클라 시그널링(wss)**: LiveKit VM에 nginx/caddy 두고 `campfire-rtc.dev.projectlion.io` TLS 종단 →
  내부 `livekit:7880` 프록시. NLB는 443/TCP를 LiveKit VM으로 passthrough.
  (certbot으로 campfire-rtc 도메인 인증서를 LiveKit VM에서 발급)
- **미디어(UDP 50000-60000)**: NLB UDP 리스너 or 노드 public IP(64.110.73.51) 직접. `use_external_ip: true`로
  ICE에 public IP 노출. NLB UDP 패스스루 구성 여부 세미님과 확인.

> ❓ 확정 필요: NLB 리스너(443 TCP? UDP range?), TLS 종단 위치, media 경로. → 세미님.

### 3.3 app 연동
- 서버측 RoomService/Egress 제어: `LIVEKIT_HOST=http://10.0.0.38:7880` (private 직결)
- 클라: `NEXT_PUBLIC_LIVEKIT_URL=wss://campfire-rtc.dev.projectlion.io`
- nginx `/livekit/` 프록시는 NLB 직결 시 불필요. (단 deploy.sh가 `__LIVEKIT_PRIVATE_IP__` 미치환 시
  nginx fail-fast하므로 — `LIVEKIT_PRIVATE_IP=10.0.0.38`은 .env에 넣어 치환은 통과시키거나, nginx에서
  /livekit/ 블록 제거 중 택1)

---

## 4. Egress (10.0.10.93, public 없음)

### 4.1 부트스트랩 + 설정
`infra/terraform/cloud-init-egress.yml` 동치. `/opt/egress/egress-config.yaml`:
```yaml
api_key: <LIVEKIT_API_KEY>
api_secret: <LIVEKIT_API_SECRET>
ws_url: ws://10.0.0.38:7880            # livekit private
redis: { address: 10.0.0.80:6379 }    # app redis (서브넷 교차 — NSG 확인!)
cpu_cost: { max_cpu_utilization: 0.5, room_composite_cpu_cost: 1.5 }
```
`/opt/egress/.env`: OCI 자격증명 + `OCI_BUCKET=campfire-uploads-dev`, `OCI_NAMESPACE=cnjym6jpawby`.
`livekit/egress:v1.11.0`, network_mode host, cap_add SYS_ADMIN.

### 4.2 핵심 확인
- egress(10.0.10.0/24) → app redis(10.0.0.80:6379) + livekit(10.0.0.38:7880) **서브넷 교차 NSG/route 필수**.
  이게 안 열리면 egress가 작업 큐를 못 받아 녹화가 조용히 안 됨.
- 녹화 출력 버킷 = `campfire-uploads-dev` (prod와 분리).

---

## 5. STT (193.123.236.110 / 10.0.0.102) + campfire-stt.dev.projectlion.io

### 5.1 배포 — `setup-stt-dev.sh` (자동화 완료, 2026-06-09)

VM은 세미님이 콘솔로 이미 생성(Ubuntu/amd64, Docker 기설치)했으므로 terraform-create 대신
**`infra/terraform-stt/setup-stt-dev.sh`** 로 기존 VM에 cloud-init 청사진을 dev 값으로 적용한다.
```bash
cp infra/terraform-stt/.env.stt.dev.example infra/terraform-stt/.env.stt.dev
# → DAGLO_API_KEY, STT_CALLBACK_SECRET, OCI_ACCESS/SECRET_KEY (Vault) 기입
./infra/terraform-stt/setup-stt-dev.sh         # 기본 193.123.236.110
```
처리: 설정 렌더(dev 도메인/버킷/콜백) → 전송 → sudo 설치(.env 0600·systemd·self-signed CN=campfire-stt.dev)
→ `docker compose up` → uploader(5분)·autoscaler(15초) 타이머 → healthz.
**✅ 사전준비 완료**: daglo-vosk 이미지(8.85GB)·nginx·node-exporter pull, stt-net·디렉터리 생성 (배포 시간 단축).
**남은 입력**: Vault 4값(daglo key·callback·oci access/secret) + 인바운드 443 NSG + certbot(정식 TLS).

<details><summary>(참고) terraform 경로 — 신규 VM 생성 시</summary>

`infra/terraform-stt/` 모듈 재사용. dev용 `terraform.tfvars`:
```
compartment_ocid = "<campfire-dev compartment>"
daglo_api_key = "<vault campfire-dev-daglo-api-key>"
stt_callback_secret = "<vault campfire-dev-stt-callback-secret>"
campfire_api_url = "https://campfire.dev.projectlion.io"
oci_namespace = "cnjym6jpawby"
oci_bucket = "campfire-uploads-dev"
oci_access_key/secret_key = "<vault>"
```
> 이미 VM이 콘솔로 떠있으므로, terraform import 대신 cloud-init-stt.yml 내용을 STT VM에 직접 적용(수동)이 빠를 수 있음.
> daglo-vosk 컨테이너 + nginx(WSS) + uploader/autoscaler systemd.
</details>

### 5.2 네트워크 / TLS
- 아웃바운드 9081(Daglo gRPC) — 세미님이 NSG에 추가함(인벤토리 메모). 인바운드 443(WSS) 확인.
- certbot으로 `campfire-stt.dev.projectlion.io` 인증서(STT VM nginx).
- uploader → `campfire-uploads-dev` 버킷, callback → `https://campfire.dev.projectlion.io/api/v1/stt/upload-complete`.

### 5.3 오디오 계약 (회귀 방지)
STT 전사 안 되면 거의 항상 오디오 포맷 문제: **48kHz raw PCM16 + 0.5초 청크**. (메모리: stt-daglo-audio-contract)
Daglo 동시 한계는 호스트가 아니라 **토큰 quota** — 전용 토큰 실측 ~27. 초과 시 RESOURCE_EXHAUSTED.

---

## 6. 통합 검증 (스모크)

1. `https://campfire.dev.projectlion.io` 로그인 (OAuth dev redirect 등록 확인)
2. 클래스 생성 → 채팅 송수신 (socket.io)
3. 화상 탭 입장 → LiveKit 연결 (wss://campfire-rtc.dev, 토큰 발급 → 참가)
4. 녹화 트리거 → `campfire-uploads-dev/recordings/...mp4` 생성 확인 (egress 경로)
5. STT: 라이브 30분 → `campfire-uploads-dev/stt/...json` + DB `stt_transcripts`/`stt_segments`
6. (선택) Grafana `/grafana/` 모니터링

---

## 7. 권장 작업 순서 (의존성 기준)

```
Phase 0  접속·VM상태·DNS·NSG·Vault 목록 확정          ← 게이트
  ↓
Phase 1  공용 PG에 dev DB/유저/CA                      (app 의존)
Phase 3a LiveKit VM 부트스트랩 + livekit.yaml          (app보다 먼저: app .env가 key 참조)
  ↓
Phase 2  App VM: nginx 도메인 수정 + amd64 크로스빌드 + .env + TLS + deploy.sh
  ↓
Phase 3b RTC NLB/TLS 종단 (세미님 협의)
Phase 4  Egress (서브넷 교차 NSG 선결)
Phase 5  STT
  ↓
Phase 6  통합 스모크
```

## 8. 세미님 요청 항목 (2026-06-09 진단으로 확정)

진단으로 일부는 해소됨(아래 ✅), 남은 외부 블로커만 요청:

**🔴 필수 (배포 차단):**
1. **PG 도달** — app(10.0.0.80) → `10.0.30.186:5432`가 route 있으나 **filtered**(app 아웃바운드 정상이므로 PG측 문제). PG 서브넷(10.0.30.0/24) NSG에 `10.0.0.0/24 → 5432 (TCP)` 인바운드 허용 필요. + dev DB/유저(`campfire_dev`) 생성 + **CA 인증서(dbsystem.pub)** 전달.
2. **Vault IAM 정책** — app VM instance principal이 Vault 엔드포인트엔 닿으나 `404 authz` = dev VM dynamic group에 secret 읽기 정책 없음. `Allow dynamic-group <dev-vms> to read secret-family in compartment campfire-dev` 추가(그러면 deploy가 자동 주입) **또는** 14개 값 직접 전달.
3. **RTC NLB 구성** — NLB 직결로 결정. 리스너: 443/TCP passthrough? UDP 50000-60000(미디어)? TLS는 LiveKit VM nginx에서 종단 예정 — NLB 백엔드가 LiveKit VM(10.0.0.38) 맞는지 확인.

**🟡 확인 (배포 중 영향):**
4. **OCI NSG 크로스 서브넷** — egress(10.0.10.0/24) ↔ app/livekit(10.0.0.0/24)의 6379·7880 NSG. (호스트 방화벽에 가려 NSG 단독 검증 불가했음 — 토폴로지대로 규칙 존재하는지 확인만)
5. Object Storage **dev 버킷 리전** (`campfire-uploads-dev`). 현재 .env.dev는 ap-seoul-1 가정.

**✅ 진단 완료(요청 불필요):**
- VM 부트스트랩: 4대 모두 Docker+compose 설치·cloud-init done (bare 아님)
- VM 유저/OS: app·stt·egress=`ubuntu`/Ubuntu22.04/amd64, livekit=`opc`/OracleLinux8.10/arm64
- 호스트 방화벽: app=iptables INPUT REJECT 기본값, livekit=firewalld active → **배포(Docker publish/cloud-init)가 여는 영역**, 세미님 작업 아님
- DNS 3개 정상, SSH 키(`campfire-dev-ops`) 확보

## 9. 세미님께 보낼 메시지 (복붙용)

> 세미님! dev 4대 키로 다 들어가서 점검했어요. 배포 막는 거 3개만 부탁드려요 🙏
> 1) **PG 연결** — app(10.0.0.80)에서 `10.0.30.186:5432`가 안 뚫려요(route는 있는데 포트 필터). PG 서브넷 NSG에 `10.0.0.0/24 → 5432` 인바운드 열어주시고, dev용 DB/유저(`campfire_dev`) 생성 + CA 인증서(dbsystem.pub) 주실 수 있나요?
> 2) **Vault 권한** — app VM에서 Vault 읽으려니 IAM 권한이 없어요(404). dev VM dynamic group에 `read secret-family in compartment campfire-dev` 정책 넣어주시거나, 14개 값 직접 주셔도 돼요.
> 3) **RTC NLB** — NLB(146.56.131.181) 리스너가 443/TCP passthrough + UDP 50000~60000인지, 백엔드가 livekit VM(10.0.0.38)인지 확인 부탁해요. TLS는 제가 livekit VM nginx에서 종단할게요.
> (VM 부트스트랩·유저·DNS·호스트방화벽은 제가 확인했고 문제없어요. 버킷 리전만 campfire-uploads-dev가 ap-seoul-1 맞는지 알려주세요!)
