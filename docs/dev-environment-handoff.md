# Dev 환경 핸드오프 (campfire-dev)

> 작성: 2026-06-11 (재헌 퇴사 인수인계). dev 환경 구축/운영 인수자용.
> 상세 셋업 절차는 `docs/dev-environment-setup.md` 참조. 이 문서는 **현재 상태 + 인수 체크리스트**.

## 1. 현재 상태 요약

| 영역 | 상태 |
|------|------|
| **App (web/api/admin)** | ✅ 라이브 — https://campfire.dev.projectlion.io (정식 Let's Encrypt TLS) |
| **DB (PostgreSQL)** | ✅ `axp_campfire` DB + `dev_axp` 유저 생성, 전체 마이그레이션 적용 |
| **LiveKit (화상)** | ✅ 동작 — wss://campfire-rtc.dev.projectlion.io (단일 노드 standalone) |
| **테스트 계정** | ✅ admin 1 + @likelion.net 20명 시드, 파이썬 부트캠프 1기 등록 |
| **Egress (녹화)** | ⬜ 미배포 |
| **STT (자막)** | ⬜ 미배포 (VM은 준비됨) |
| **Vault 연동** | ⬜ 미구현 (현재 .env 직접 방식 — 아래 6번 참조) |

## 2. 인프라 인벤토리

| 역할 | VM/리소스 | Public IP | Private IP | 도메인 |
|------|-----------|-----------|-----------|--------|
| App | vm-campfire-dev-app | 132.226.227.138 | 10.0.0.80 | campfire.dev.projectlion.io |
| LiveKit | vm-campfire-dev-livekit-1 | 64.110.73.51 | **10.0.0.106** ⚠️ | campfire-rtc.dev.projectlion.io |
| Egress | vm-campfire-dev-egress | — | 10.0.10.93 | — |
| STT | vm-campfire-dev-stt | 193.123.236.110 | 10.0.0.102 | campfire-stt.dev.projectlion.io |
| Managed PG | — | — | 10.0.30.186 | (DB=axp_campfire, user=dev_axp) |
| Object Storage | bucket `campfire-uploads-dev` (ns cnjym6jpawby) | — | — | region **ap-seoul-1** |
| OCI Vault | `vault-campfire-dev-secrets` (campfire-dev 컴파트먼트) | — | — | secret 14개 |

⚠️ **livekit 사설 IP가 `10.0.0.38`이 아니라 `10.0.0.106`입니다** — VM 재생성 때 바뀜. 옛 인벤토리/문서의 .38은 죽은 IP. `.env.dev`의 `LIVEKIT_HOST`/`LIVEKIT_PRIVATE_IPS`가 10.0.0.106이어야 함.

## 3. 접근 권한 (인수자가 확보해야 할 것)

1. **SSH 키**: `campfire-dev-ops`(ed25519). app·livekit·stt VM 공통, 유저 `ubuntu`. (재헌 로컬 `~/.ssh/oci_campfire_dev`)
2. **OCI CLI 접근**: ap-seoul-1, campfire-dev 컴파트먼트. (인스턴스/네트워크/Vault list 가능. **단 OCI LB(NLB)·Vault secret-bundle read·prod는 권한 추가 필요할 수 있음**)
3. **PG admin 계정**: `axp_admin` (세미님 제공) — DB/유저 생성·관리용. (인스턴스엔 빈 깡통만 와서 dev_axp/axp_campfire를 직접 생성했음)
4. **DNS**: projectlion.io는 외부 DNS(OCI 아님). 레코드 변경은 DNS 관리자(세미님) 통해야 함.

## 4. 핵심 파일 (이 브랜치/레포)

| 파일 | 용도 |
|------|------|
| `infra/deploy-dev.sh` | **dev 배포 스크립트** (app core만: pgbouncer·redis·web·api·admin·nginx). 사용 `./infra/deploy-dev.sh [APP_IP]` |
| `.env.dev.example` | dev env 템플릿. `cp .env.dev.example .env.dev` 후 채움. base+시크릿 구조(prod와 동일) |
| `infra/nginx/nginx.dev.conf`, `campfire-locations.dev.inc` | dev nginx (deploy가 overlay) |
| `infra/docker/docker-compose.prod.yml` | 공용 compose. `PG_CA_FILE` 변수화돼 dev는 dbsystem_dev.pub 사용 |
| `docs/dev-environment-setup.md` | 상세 셋업 런북 |

## 5. 배포 방법

```bash
# 0) 로컬에 .env.dev + infra/docker/pgbouncer/dbsystem_dev.pub 준비 (둘 다 gitignore, 안전채널로 받기)
# 1) ⚠️ SSH 키를 agent에 등록 (스크립트가 -i 없이 ssh 호출함)
ssh-add ~/.ssh/oci_campfire_dev
# 2) 배포 (app VM IP 기본 132.226.227.138)
./infra/deploy-dev.sh
```
- amd64 크로스빌드(QEMU)라 빌드가 느림(~10분). `.env` 값 바뀌면 풀 재빌드.
- TLS: 최초엔 self-signed → certbot webroot로 정식 발급 (app은 `campfire-dev`, rtc는 `campfire-rtc` cert-name). nginx가 도커라 `certbot --nginx`는 안 됨 → **webroot 방식 사용**.

## 6. 시크릿/값의 위치 (실값은 안전채널로)

- **운영 중 .env**: dev app VM `/opt/campfire/infra/docker/.env` (실값 다 있음). 인수자는 여기서 확보 가능.
- **로컬 .env.dev**: 재헌 맥 `~/Desktop/campfire/.env.dev` — 안전채널로 전달.
- **OCI Vault** `vault-campfire-dev-secrets`: 14개 secret 존재(`campfire-dev-*`). ⚠️ **현재 코드는 Vault를 안 읽음** — secret 설명에 "ESO sync to K8s"라 적힌 건 K8s+ESO 배포 전제였으나 실제 배포는 VM+docker-compose라 미적용. VM에서 쓰려면 별도 fetch 스크립트 필요(미구현). Vault 14개 → env 매핑은 `docs/dev-environment-setup.md` §0.2 참조.
- **CA 인증서**: `dbsystem_dev.pub` (dev managed PG CA). gitignore. 안전채널로.

## 7. 테스트 계정 (비번은 안전채널/별도 전달)

- **최고관리자**: `admin@likelion.org` (globalRole=ADMIN)
- **시드 계정**: prod `@likelion.net` 활성유저 20명(USER15/ADMIN4/BOT1), 역할 유지. 전원 동일 비번. "파이썬 부트캠프 1기"(`kdt-python-1st`)에 STUDENT로 등록됨.
- 로그인: 이메일/비번 (`/api/login`). SSO(LIKELION_SSO)는 시크릿 채우면 동작.

## 8. 남은 작업 (TODO)

1. **Egress(녹화)** 배포 — livekit에 redis 합류 필요(현재 livekit standalone). 버킷 `campfire-uploads-dev`.
2. **STT(자막)** 배포 — STT VM 준비됨. `infra/terraform-stt/` 모듈 재사용. `STT_CALLBACK_SECRET` 채워야 함(현재 빈칸).
3. **LIKELION_SSO_SECRET** — SSO 로그인 쓰려면 prod 값 채우기(현재 빈칸).
4. **Vault fetch 스크립트** — 원하면 VM에서 Vault→.env 주입 자동화 (instance-principal + dynamic group secret-read 정책 필요).
5. **deploy-dev.sh 개선** (9번 참조).

## 9. 알려진 함정 / 주의

- **RTC NLB(146.56.131.181) 죽어있음** — 백엔드가 옛 livekit IP(.38) 가리킴. 우회로 **DNS를 노드 직결(64.110.73.51)**로 변경해 해결함. NLB 살리려면 백엔드를 10.0.0.106으로 고쳐야(세미님).
- **livekit VM은 docker compose 플러그인 없음** — `docker run`으로 컨테이너 띄움. iptables(OCI 기본 REJECT) 7880/7881/443/80/UDP50000-60000 수동 개방함(영구저장됨).
- **deploy-dev.sh 거친 부분**: (1) ssh/scp/rsync가 `-i` 없이 호출 → ssh-agent 의존. (2) rsync exclude 불완전 — `infra/terraform-stt/.terraform`·tfstate가 app VM으로 전송됨(개선 권장). (3) .env 변경 시 풀 재빌드.
- **env 구조**: dev `.env`는 base+시크릿만. `DATABASE_URL`·`CORS_ORIGIN`·`NEXTAUTH_URL`·`NEXT_PUBLIC_*`·`AUTH_TRUST_HOST`는 compose가 `APP_URL`/`DB_*`/`LIVEKIT_URL`에서 자동 조립(.env에 안 적음). `APP_BASE_URL`은 dev라서 반드시 오버라이드.

## 10. 안전채널로 전달할 것 (git 금지)

- [ ] `.env.dev` (실 시크릿 포함)
- [ ] `infra/docker/pgbouncer/dbsystem_dev.pub` (CA 인증서)
- [ ] SSH 키 `oci_campfire_dev` (campfire-dev-ops)
- [ ] 테스트 계정 비번 (admin, 시드 20명)
- [ ] PG admin(axp_admin) 비번 / OCI 접근 자격
