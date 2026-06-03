# STT 운영 전환 디버깅 회고 + 재시작 절차 (2026-06-02)

> **✅ 2026-06-02 운영 검증 완료** — `DEL stt:pool stt:slots:daglo-1` 후 다른 PC에서
> session 응답 wsUrl이 `wss://stt.campfire.likelion.net/daglo-1`(도메인)로 정상 표시,
> transcript 수집 확인. 최종 블로커는 §2의 Redis `stt:pool` 캐시였음.
>
> 멀티-스피커 STT를 실제 운영 가능 상태로 만드는 과정에서 발견·수정한 이슈 전체 기록.
> 환경을 깨끗이 클리어하고 다시 검증할 때 이 문서의 §3(재시작 절차)부터 따른다.
> 관련 메모리: stt-daglo-audio-contract, stt-vm-oci-uploader, stt-slot-pool

---

## 1. 해결된 버그 (발견 순서)

| # | 증상 | 근본 원인 | 수정 | PR |
|---|---|---|---|---|
| 1 | 전사 0건, vosk 크래시 `int(None)` | 클라가 config를 top-level로 전송 (서버는 `{config:{...}}` 기대) | `useStt`가 `{config:{...}}` 중첩 전송 | #68 |
| 2 | gRPC `RST_STREAM`/`INTERNAL` 거부 | 클라가 16kHz로 **다운샘플**해 보냄 (vosk는 48kHz raw 기대) | `pcm-encoder` 다운샘플 제거, 48kHz raw 송신 | #72 |
| 3 | `Total responses: 0` (전사 안 됨) | 청크가 0.1초로 너무 잘음 (운영 30+ 서버는 0.5초) | 청크 0.5초로 | #75 |
| 4 | 업로드 0건 (`aws: not found`) | cloud-init이 `pip3` 앞에 `python3-pip` 설치 누락 | `apt-get install -y awscli` | (cloud-init) |
| 5 | OCI 업로드 안 됨 / 강의중 skip | `-mmin +1` 안정화 대기가 실시간 파일 영구 skip | 대기 제거 + 스테이징 복사 + 덮어쓰기 + KST 정리 | #83 |
| 6 | vosk `ENOENT` 새 코스 디렉토리 | 업로더 `find -type d -empty -delete`가 conversations **루트째 삭제** | `-mindepth 1` | #96 |
| 7 | 재연결(2차) `POOL_FULL` 503 | `previousDagloId`를 정상 연결에도 전송 → 유일 daglo 제외 → 후보 0 | failover에만 전송 + exclude fallback | #86 |
| 8 | 슬롯 누수 (다 쓴 코스가 풀 점유) | `releaseSlot`이 Daglo callback에만 의존(제거됨) | webhook `room_finished`에서 release | #87 |
| 9 | 다른 PC에서 STT 안 됨 (인증서) | STT VM nginx가 **self-signed TLS** (해당 PC만 예외 수락돼 됐던 것) | LE 인증서 발급(HTTP-01) + 도메인 `stt.campfire.likelion.net` | (운영) |

## 2. 최종 막힌 원인 — Redis `stt:pool` 캐시 (이번 재시작의 핵심)

self-signed → LE 전환을 위해 `STT_DAGLO_POOL` url을 `wss://131.186.31.148/daglo-1` → `wss://stt.campfire.likelion.net/daglo-1`로 바꾸고 재배포했으나, **session 응답 wsUrl이 계속 131.186**이었다.

**근본 원인**: `stt-pool.ts`의 `getPool()`이 **Redis `stt:pool`을 우선** 읽고, 없을 때만 env로 `seedPool()`한다. `seedPool`은 부팅 시 강제 호출되지 않는다. 따라서:
- 최초 STT 사용 시 131.186으로 `stt:pool`이 seed되어 Redis에 **영구 고정**
- 이후 env를 도메인으로 바꾸고 재배포해도 `getPool`은 Redis 옛값(131.186)을 반환
- env 변경이 런타임/배포로 반영되지 않음

`stt:slots`(슬롯)는 DEL했지만 `stt:pool`(풀 정의)은 DEL하지 않아 놓친 것.

## 3. 재시작 절차 (깨끗한 검증)

> 코드(PR #68/#72/#75/#83/#86/#87/#96)는 머지됨. 환경(Redis state)만 클리어 후 재검증.

1. **운영 .env 확인** — STT_DAGLO_POOL이 도메인인지 (prod web `152.70.246.166`):
   ```
   sudo grep STT_DAGLO_POOL /opt/campfire/infra/docker/.env
   # → wss://stt.campfire.likelion.net/daglo-1 이어야 함
   ```
2. **Redis STT state 전체 클리어** (prod web):
   ```
   docker exec campfire-redis redis-cli --scan --pattern "stt:*" | xargs -r -n1 docker exec campfire-redis redis-cli DEL
   # 또는 개별: DEL stt:pool / stt:slots:daglo-1 / stt:assignment:* / stt:segment-seq:*
   ```
   → 다음 getPool 호출 시 env(도메인)로 재seed
3. **#86/#87/#96 배포 확인** — 머지만 됐으면 `./infra/deploy.sh 152.70.246.166`로 코드 반영
4. **STT VM 상태 확인** (`131.186.31.148`):
   - LE 인증서: `openssl s_client -connect stt.campfire.likelion.net:443 | issuer` → Let's Encrypt
   - conversations 디렉토리 존재 + uploader `-mindepth 1` 적용됨
   - daglo/nginx Up
5. **검증** — 다른 PC(하드 리프레시) → 강의실 → 마이크 ON 말하기:
   - session 응답 wsUrl = `wss://stt.campfire.likelion.net/daglo-1`
   - vosk 로그 `Room ID` + `transcript`
   - conversations JSON → 5분 내 OCI 적재

## 4. 근본 개선 제안 (재발 방지)

- **`stt:pool` 캐시 무효화**: `getPool`이 env와 Redis를 비교해 다르면 재seed, 또는 부팅 시 `seedPool` 강제 호출. (env 변경이 항상 반영되도록) — 현재는 Redis가 영구 우선이라 url 변경 시 수동 DEL 필요.
- **`STT_DAGLO_POOL` 관리**: `deploy.sh`의 `.env` 템플릿엔 없어 수동 관리. 배포 시 보존되나(기존 .env 유지 분기), 신규 서버/`.env` 재생성 시 누락 위험.
- **STT VM TLS 자동갱신**: LE 90일 갱신을 위해 iptables 80 영구화(`netfilter-persistent save`) + cert 갱신 시 `/opt/stt/tls`로 복사하는 renew deploy-hook 필요. 현재는 HTTP-01 80 임시 오픈 상태.
- **cloud-init 정합**: 현재 VM은 SSH 수동 패치(awscli/uploader/cert)가 다수. cloud-init과 드리프트 — 다음 VM 재생성 전 cloud-init에 전부 반영 필요.
