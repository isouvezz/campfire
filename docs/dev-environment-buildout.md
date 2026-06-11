# Dev 환경 구축 완료 기록 (campfire-dev)

> 작성: 2026-06-11. dev 환경(app·DB·화상·녹화·자막) 전체 구축 기록 + 인수인계.
> 빠른 진입점은 `dev-environment-handoff.md`, 상세 셋업 절차는 `dev-environment-setup.md` 참조.
> (모니터링/Grafana 구성은 이 문서 범위 밖 — 별도)

## 현황 (2026-06-11)

| 영역 | 상태 | 접속/확인 |
|------|------|----------|
| **App (web/api/admin)** | ✅ 라이브 | https://campfire.dev.projectlion.io (정식 TLS) |
| **DB (PostgreSQL)** | ✅ 생성+마이그레이션 | `axp_campfire` / 유저 `dev_axp` @ 10.0.30.186 |
| **테스트 계정** | ✅ 시드 | admin + @likelion.net 20명, "파이썬 부트캠프 1기" 등록 |
| **LiveKit (화상)** | ✅ 멀티노드 | wss://campfire-rtc.dev.projectlion.io |
| **Egress (녹화)** | ✅ 동작 | service ready, 녹화→OCI 업로드 검증됨 |
| **STT (자막)** | ✅ 동작 | wss://campfire-stt.dev.projectlion.io/daglo-1, OCI 업로드 검증됨 |

## 인프라 인벤토리

| 역할 | VM | Public IP | Private IP | 비고 |
|------|-----|-----------|-----------|------|
| App | vm-campfire-dev-app | 132.226.227.138 | 10.0.0.80 | amd64, Docker compose 있음 |
| LiveKit | vm-campfire-dev-livekit-1 | 64.110.73.51 | **10.0.0.106** ⚠️ | arm64, compose 플러그인 없음(docker run) |
| Egress | vm-campfire-dev-egress | (없음) | 10.0.10.93 | bastion=app 경유, **서브넷 10.0.10.0/24** |
| STT | vm-campfire-dev-stt | 193.123.236.110 | 10.0.0.102 | amd64 |
| Managed PG | — | — | 10.0.30.186 | DB=axp_campfire user=dev_axp, admin=axp_admin |
| Object Storage | bucket `campfire-uploads-dev` | — | — | ns cnjym6jpawby, **region ap-seoul-1** |

⚠️ **livekit 사설 IP = `10.0.0.106`** (재생성 때 `10.0.0.38`에서 바뀜. 공인 64.110.73.51은 유지). 옛 .38은 죽은 IP.

## 1. App + DB + 계정

- **DB는 우리가 생성**: 인프라가 빈 PG 인스턴스만 줘서(`pg-axp-dev`=OCI 인스턴스명, 내부 DB 없었음), admin 계정 `axp_admin`으로 직접 생성:
  ```sql
  GRANT dev_axp TO axp_admin;   -- SET ROLE 위해 멤버십 필요
  CREATE ROLE dev_axp LOGIN PASSWORD '...';
  CREATE DATABASE axp_campfire OWNER dev_axp;
  GRANT ALL PRIVILEGES ON DATABASE axp_campfire TO dev_axp;
  ```
- **배포**: `infra/deploy-dev.sh` (로컬 `.env.dev`→서버 업로드, amd64 크로스빌드, pgbouncer+nginx). ⚠️ ssh를 `-i` 없이 호출 → `ssh-add ~/.ssh/oci_campfire_dev` 먼저.
- **계정**: 이메일/비번 로그인(`/api/login`). 최고권한 `global_role=ADMIN`. 테이블=`users`(복수). 비번=bcrypt.
  - admin: `admin@likelion.org` (비번은 안전채널 전달)
  - prod `@likelion.net` 활성 20명 시드(역할 유지, 공통 비번은 안전채널 전달)

## 2. LiveKit (멀티노드)

- `/opt/livekit/livekit.yaml` (수동, docker run — compose 플러그인 없음). `livekit/livekit-server:v1.11.0`, network host.
- **멀티노드(redis 기반)**: `redis:{address:10.0.0.80:6379, db:1}` + node_selector(sysload/clients/lowest). app redis는 비번 없음·사설IP 바인드라 교차호스트 도달 OK.
- 클라 wss: `campfire-rtc.dev` → **RTC NLB(146.56.131.181)는 죽어서**(백엔드 stale .38) **DNS를 노드 공인 64.110.73.51로 직결**(세미님 변경). 노드 nginx(apt)가 443 TLS 종단(certbot) → livekit:7880. 미디어 UDP 50000-60000 노드 직결.
- iptables(OCI 기본 REJECT): 7880(10.0.0.0/24+10.0.10.0/24)·7881·443·80·UDP50000-60000 개방·영구저장.

## 3. Egress (녹화)

- egress VM `/opt/egress/egress-config.yaml`+`.env` (수동, docker run, network host, cap SYS_ADMIN). `livekit/egress:v1.11.0`.
- redis `address:10.0.0.80:6379 **db:1**`(livekit과 정합 — 안 맞으면 작업 못 받음). ws_url `ws://10.0.0.106:7880`.
- OCI 업로드 자격은 **앱이 egress 요청에 per-request 전달**(egress-config엔 storage 섹션 없음). egress-config의 api_key/secret=livekit 키.
- livekit iptables에 **egress 서브넷 10.0.10.0/24 → 7880** 추가해야 egress가 livekit 도달(기존 10.0.0.0/24만 허용했었음).

## 4. STT (자막)

- `infra/terraform-stt/setup-stt-dev.sh` 실행(로컬 `.env.stt.dev`→STT VM 푸시). daglo-vosk·stt-nginx(443 WSS)·node-exporter + uploader/autoscaler systemd 타이머.
- 필요값: `DAGLO_API_KEY`(apis.daglo.ai 클라우드 키 — **Vault 14개에 없음**, prod STT VM `/opt/stt/.env` 또는 세미/리드), OCI키(app 재활용), `STT_CALLBACK_SECRET`(생성·app↔STT 동기화).
- STT VM **docker compose 플러그인 없어서** v2 바이너리 설치함.
- TLS: 80 iptables 열고 `certbot certonly --standalone`(stt-nginx는 443이라 80 free) → /opt/stt/tls → `docker restart stt-nginx`. 외부 `https://campfire-stt.dev/daglo-1` → 426(WS)+ssl_verify=0.
- 파이프라인: 브라우저 → `/api/v1/stt/session`(슬롯 할당, Redis Lua 원자적, `POOL_FULL`이면 503) → 슬롯 받으면 daglo URL → **브라우저가 daglo에 PCM 직결**(48kHz raw + 0.5초 청크). 슬롯 게이트는 컨트롤플레인(앱이 URL 안 주면 못 붙음), daglo 엔드포인트 자체는 공개.

## ⚠️ 주요 함정/버그 (재발 방지)

1. **🔴 OCI secret key 끝 `=`(base64 패딩) 누락** → 모든 OCI 업로드 `SignatureDoesNotMatch` 실패 (STT 자막·egress 녹화·앱 업로드 전부). prod는 `...H6s=`인데 dev .env는 `...H6s`였음. **OCI_STORAGE_SECRET_KEY는 반드시 `=`로 끝나야 함.** app `.env`·egress·STT 전부 전파해 고침.
2. **awscli**: STT uploader가 `aws s3 cp` 쓰는데 setup이 awscli 설치 안 함(주석만 있고 실제 `apt install` 라인 없음). + apt awscli v1은 urllib3 v2와 충돌(`DEFAULT_CIPHERS`) → **awscli v2 번들 설치** 필요. uploader.env는 OCI키를 `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` 이름으로 씀.
3. **.env 따옴표**: `DIRECT_URL`/`DATABASE_URL`은 `&` 포함 → deploy가 `source .env` 하므로 **반드시 따옴표**. STT_DAGLO_POOL(JSON)은 작은따옴표. 값 뒤 인라인 주석 금지(값에 섞임).
4. **인증서명**: dev PG CA = `dbsystem_dev.pub`. `compose.prod.yml`은 `${PG_CA_FILE:-dbsystem.pub}` 변수화(prod 기본 유지).
5. **compose 파생 변수**: `DATABASE_URL`·`CORS_ORIGIN`·`NEXTAUTH_URL`·`NEXT_PUBLIC_*`·`AUTH_TRUST_HOST`는 compose가 `APP_URL`/`DB_*`/`LIVEKIT_URL`에서 자동 조립 → `.env`에 안 적음(prod와 동일 구조). `APP_BASE_URL`만 dev 오버라이드 필요.
6. **livekit/egress 설정은 VM 수동**(deploy-dev.sh 미통합). STT는 setup-stt-dev.sh 있음. 인수 위해 livekit/egress도 스크립트화 권장.

## 핸드오프 — 안전채널 전달 (git 금지)

- `.env.dev`(실 시크릿), `infra/docker/pgbouncer/dbsystem_dev.pub`, `infra/terraform-stt/.env.stt.dev`
- SSH 키 `~/.ssh/oci_campfire_dev` (campfire-dev-ops)
- 테스트 계정 공통 비번, PG admin(`axp_admin`) 비번, DAGLO_API_KEY
- OCI 접근(ap-seoul-1, campfire-dev 컴파트먼트)

## 남은 작업

- egress·STT 녹화/전사 e2e(앱 기능으로 실테스트)
- `LIKELION_SSO_SECRET`(SSO 로그인용 — 현재 빈칸, prod 값 필요)
- livekit/egress setup 스크립트화(레포 영속)
- (Vault) 코드엔 Vault 연동 없음 — 원래 ESO+K8s 전제였으나 실제 dev는 VM docker-compose. 쓰려면 배포시 fetch 스크립트 필요
