# 배포 이미지 전송 rsync 델타 전환 (Option A)

> 작성일: 2026-05-26 · 상태: 설계 승인 대기

## 배경

현재 `infra/deploy.sh`는 로컬(Mac, arm64)에서 web/api/admin 이미지를 빌드한 뒤
`docker save | gzip -1 | scp | docker load`로 운영 서버에 통째로 전송한다.
이 방식은 **코드 한 줄만 바꿔도 전체 이미지 tar(~1.2GB, gzip 후 ~3–400MB)를 매번 전송**한다.

이미지 구조 분석 결과:
- web/api/admin은 multi-stage 빌드의 최종 `runner` 스테이지만 이미지로 남는다.
- layer 구성 = `node:20-alpine 베이스(배포마다 고정)` + `standalone/static/public/prisma COPY layer(코드 변경 시에만 변경)`.
- 즉 **배포 간 바뀌는 건 앱 layer뿐**이고 베이스 layer는 동일 → layer 단위 중복 제거 여지가 크다.
- storage driver는 `overlay2`라 `docker save`가 legacy 포맷(layer별 tar 연결)을 생성 → 안 바뀐 layer는 바이트가 동일 → **rsync 델타 전송이 효과적**.

대안 비교(브레인스토밍 결론):
- **A. rsync 델타 전송** — deploy.sh만 수정, 레지스트리·인증·새 의존성 불필요. **채택.**
- B. 셀프호스팅 `registry:2` — layer dedup 보장하나 compose 태그 + 레지스트리 컨테이너 필요.
- C. GHCR — PAT·공개범위·토큰 갱신 등 인증 lifecycle 부담 최대.

A를 먼저 적용해 실측하고, 절감이 부족하면(예: tar 바이트 불안정) B로 승급한다.

## 목표

매 배포 full tar 전송을 **직전 배포 tar 대비 델타(바뀐 layer)만 전송**으로 교체한다.
빌드·migration·롤백·health 등 다른 단계는 건드리지 않는다.

비목표(YAGNI):
- 빌드 시간 단축(layer cache는 이미 사용 중) — 이 작업 범위 아님.
- migration 단계 prisma 재설치 캐싱 — 별도 작업.
- compose `image:` 태그 도입 / 레지스트리 — Option B 영역, 보류.

## 변경 범위

- **수정 파일: `infra/deploy.sh` 단 1개.** `[4/9]` 전송 블록(현재 196–201줄)과
  관련 변수·trap·주석만 교체한다.
- **무수정:** `docker-compose.prod.yml`, Dockerfile.*, `[3.5]` 롤백(`pre-deploy.sh`),
  `[3.6]` compose 검증, `[5]` 데이터 서비스, `[6]` migration, `[7]` 전체 시작, `[9]` health.

`deploy.sh`는 CONSTITUTION 금지 영역(Review Gate)이므로 외과적 수정만 하고 런타임 검증을 동반한다.

## 구현 중 발견 — 단일 tar rsync 델타는 무효, OCI dir + `--checksum`으로 선회

실측(2026-05-26)으로 **단일 tar에 대한 rsync 델타가 작동하지 않음**을 확인했다:

- `docker save`는 **동일 이미지를 리빌드 없이 2회 저장해도 tar 바이트가 다르다**(byte 143부터 상이).
  rsync 델타가 `Matched data: 0 bytes` — 전혀 매칭하지 못하고 전체 재전송(`-z` 압축 효과만).
- 원인: tar 멤버 헤더/정렬 비결정성. macOS 기본 rsync 2.6.9의 약한 델타도 가중.

반면 tar를 **추출한 OCI 레이아웃**은 안정적이다:

- 포맷이 `blobs/sha256/<digest>` — **content-addressed**(파일명 = 내용 sha256).
- 두 저장본의 blob 파일 목록(이름·크기)이 동일, 큰 layer blob의 mtime도 안정(`1779779011`).
- 따라서 **디렉터리 단위 rsync + `--checksum`** 이면 안 바뀐 layer는 내용 해시 일치로 skip,
  바뀐 app layer만 새 digest 파일로 전송. tar 정렬 비결정성·rsync 버전과 무관하게 견고.

실측 결과(동일 내용 2차 전송):
- 단일 tar `--inplace`: sent **291MB** (무효, `-z` 압축분만)
- OCI dir `--size-only`: sent **4.5KB** (단, manifest/index가 같은 크기로 바뀌면 stale 위험 → 불채택)
- OCI dir `--checksum`: **0 files transferred, sent 4.2KB** (채택 — 정확 + near-zero)

Linux 서버에서 `tar -c -C <dir> . | docker load` 라운드트립도 검증 완료(3개 이미지 정상 로드).

### 함정 — `[2/9]` 소스 전송의 `--delete`가 `REMOTE_IMG_DIR`을 지움

구현 후 5회 배포까지 매번 전부 재전송돼 빌드 비결정성을 의심했으나, 계측(`rsync -i`) 결과
**빌드·save·rsync 모두 정상**이고 blob은 동일했다. 진짜 원인은 별도였다:

- `[2/9] 소스코드 전송`이 `rsync -azP --delete "$PROJECT_ROOT/" → /opt/campfire/`를 수행.
- 영속 캐시 `/opt/campfire/.deploy/images`는 소스 트리에 없으므로 `--delete`가 **매 배포 삭제**.
- 따라서 `[4/9]`의 rsync는 항상 빈 basis에 전체 전송.
- 추가로, 캐시 변수명을 line 11의 기존 `REMOTE_DIR`(=`/opt/campfire`, 소스 전송 대상)과
  같게 둬 **변수 충돌** 위험도 있었다.

**해결:**
1. `[2/9]` 제외 목록에 `--exclude='.deploy/'` 추가 → 캐시가 소스 `--delete`에서 보존됨.
2. 캐시 변수를 `REMOTE_IMG_DIR`로 개명 → line 11 `REMOTE_DIR`과 분리.

검증(수정 후): 무변경 2차 배포 이미지 전송 **291MB → 6.4KB (speedup 139890)**, health 통과.

## 설계 (최종)

### 변수 (현 180–182줄 교체)

```bash
LOCAL_ENV="/tmp/campfire-deploy-env-$$"
LOCAL_DIR="/tmp/campfire-images"                 # docker save를 OCI 레이아웃으로 풀어둠. 매 배포 재생성
REMOTE_DIR="/opt/campfire/.deploy/images"        # 서버 영속 — content-addressed blob 캐시
```

- 단일 tar(`*.tar`) → **OCI 레이아웃 디렉터리**. blob은 내용 주소 지정이라 layer 단위 dedup이 견고.
- `REMOTE_DIR`은 `/opt/campfire/.deploy/`(영속). 다음 배포에서 안 바뀐 blob 재사용.
- trap 정리 대상: `LOCAL_ENV`, `LOCAL_DIR`(`rm -rf`). **`REMOTE_DIR`은 정리 안 함**(영속).

### 전송 블록 (현 195–202줄 교체)

```bash
echo "  ✓ 로컬 빌드 완료 — save(OCI dir) + rsync 전송..."
rm -rf "$LOCAL_DIR" && mkdir -p "$LOCAL_DIR"
docker save docker-web:latest docker-api:latest docker-admin:latest | tar -x -C "$LOCAL_DIR"
DIR_SIZE=$(du -sh "$LOCAL_DIR" | cut -f1)
echo "  • 이미지 크기: $DIR_SIZE — rsync 시작(바뀐 layer blob만 전송)"
ssh "$SSH_USER@$SERVER_IP" "mkdir -p $REMOTE_DIR"
rsync -a --delete --checksum -z --stats -e ssh "$LOCAL_DIR/" "$SSH_USER@$SERVER_IP:$REMOTE_DIR/"
ssh "$SSH_USER@$SERVER_IP" "tar -c -C $REMOTE_DIR . | docker load"
echo "  ✓ 빌드 + 전송 완료"
```

rsync 플래그 의미:
- `-a`: 권한·시간 보존(아카이브 모드).
- `--delete`: 소스에 없는 옛 blob을 목적지에서 삭제 → `REMOTE_DIR` 무한 증가 방지.
- `--checksum`: mtime이 아닌 **내용 해시**로 skip 판정. content-addressed blob은 해시 일치로 skip,
  바뀐 manifest/index(크기 같아도 내용 다름)는 정확히 전송(`--size-only`의 stale 위험 회피).
- `-z`: 실제 전송하는 파일만 압축.
- `--stats`: 전송 파일 수/바이트 로그 → 절감 실측 근거.

`docker load` 후 `REMOTE_DIR`을 **삭제하지 않는다**. 영속 blob 캐시가 다음 배포 dedup의 기준.

### 흐름

1. 로컬 빌드(기존 191–194줄 유지) → `docker save | tar -x`로 OCI dir 생성.
2. 서버 `REMOTE_DIR` 보장 → rsync `--checksum`이 안 바뀐 blob skip, 바뀐 layer만 전송.
3. 서버에서 `tar -c | docker load`로 적재 → 롤백(3.5)이 보존한 `:previous` 태그 체계 그대로 동작.

## 에러 처리

| 상황 | 동작 |
|------|------|
| 최초 배포(서버에 basis 없음) | rsync가 전체 blob 전송(scp와 동일). 이후 배포부터 안 바뀐 blob skip. self-heal. |
| `/tmp` 재부팅 소거 | `LOCAL_DIR`은 매 배포 재생성이라 무관. `REMOTE_DIR`은 `/opt` 영속. |
| `REMOTE_DIR` 손상/불일치 | `--checksum`이 불일치 blob을 재전송해 자가 치유. 심각 시 `tar/docker load` 실패 → health 이전 단계라 `set -e`로 fail-fast. 복구: 서버 `rm -rf $REMOTE_DIR` 후 재배포(전체 전송). |
| 서버 디스크 부족 | ~900MB 상주(`--delete`로 옛 blob 정리, 무한증가 없음). 기존 `[+] 디스크 정리` 단계로 관리. |

## 검증 (Definition of Done)

1. **무변경 재배포**: 코드 변경 없이 한 번 더 배포 → rsync `--stats`의 *Total bytes sent*가
   tar 전체 크기 대비 급감(수십 MB 수준) + `speedup` 큰 값 확인.
2. **1줄 변경 배포**: web 코드 1줄 수정 후 배포 → sent bytes가 바뀐 app layer 크기 수준인지 확인.
3. 두 경우 모두 `[9/9] health 검사` 통과 + 운영에서 실제 변경 반영 확인(chrome-devtools 또는 브라우저).
4. 첫 적용 배포는 basis가 없어 full 전송이 정상임을 인지하고, **두 번째 배포부터** 절감 측정.

## 롤백(이 변경 자체의)

deploy.sh 한 파일 수정이므로 git revert로 즉시 원복 가능. 원복 시 서버의 `REMOTE_DIR`은
방치해도 무해. 정리하려면 `rm -rf /opt/campfire/.deploy/images`.
