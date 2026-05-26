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

## 설계

### 변수 (현 180–182줄 교체)

```bash
LOCAL_ENV="/tmp/campfire-deploy-env-$$"
LOCAL_TAR="/tmp/campfire-images.tar"             # 압축 X, 매 배포 덮어씀, trap에서 정리
REMOTE_TAR="/opt/campfire/.deploy/images.tar"    # 서버 영속 — rsync 델타 basis
```

- `LOCAL_TAR`은 `.tar.gz` → `.tar`(무압축). gzip은 layer 바이트를 섞어 델타 매칭을 깨므로 제거.
- `REMOTE_TAR`은 `/tmp`(재부팅 시 소거) → `/opt/campfire/.deploy/`(영속). 다음 배포의 델타 기준이 된다.
- trap의 임시 파일 정리는 `LOCAL_ENV`, `LOCAL_TAR` 대상 유지. **`REMOTE_TAR`은 정리 대상 아님**(영속).

### 전송 블록 (현 196–201줄 교체)

```bash
echo "  ✓ 로컬 빌드 완료 — save + rsync 델타 전송..."
docker save docker-web:latest docker-api:latest docker-admin:latest -o "$LOCAL_TAR"
TAR_SIZE=$(du -h "$LOCAL_TAR" | cut -f1)
echo "  • tar 크기: $TAR_SIZE — rsync 시작(직전 배포 대비 델타만 전송)"
ssh "$SSH_USER@$SERVER_IP" "mkdir -p $(dirname "$REMOTE_TAR")"
rsync --inplace --partial -z --stats -e ssh "$LOCAL_TAR" "$SSH_USER@$SERVER_IP:$REMOTE_TAR"
ssh "$SSH_USER@$SERVER_IP" "docker load -i $REMOTE_TAR"
echo "  ✓ 빌드 + 전송 완료"
```

rsync 플래그 의미:
- `--inplace`: 목적지 파일을 제자리 갱신(2배 공간 불필요, 다음 델타 basis 유지).
- `--partial`: 전송 중단 시 부분 파일 보존 → 재시도 시 이어받기.
- `-z`: 전송하는 델타만 압축(파일 자체는 무압축 유지 → 델타 매칭은 raw layer에서).
- `--stats`: 실제 전송 바이트/speedup를 로그에 출력 → 절감 실측 근거.

`docker load` 후 `rm -f $REMOTE_TAR`를 **하지 않는다**(현 200줄과의 차이). 영속 tar가 다음 배포 델타의 basis다.

### 흐름

1. 로컬 빌드(기존 191–194줄 유지) → `docker save -o` 무압축 tar 생성.
2. 서버에 `.deploy` 디렉터리 보장 → rsync가 직전 `REMOTE_TAR`와 비교해 바뀐 블록만 전송.
3. 서버에서 `docker load -i`로 적재 → 롤백(3.5)이 보존한 `:previous` 태그 체계는 그대로 동작.

## 에러 처리

| 상황 | 동작 |
|------|------|
| 최초 배포(서버에 basis 없음) | rsync가 전체 전송(scp와 동일). 이후 배포부터 델타. self-heal. |
| `/tmp` 재부팅 소거 | `LOCAL_TAR`은 매 배포 재생성이라 무관. `REMOTE_TAR`은 `/opt` 영속. |
| `REMOTE_TAR` 손상/불일치 | `docker load` 실패 → health 이전 단계라 `set -e`로 fail-fast. 복구: 서버에서 `rm -f $REMOTE_TAR` 후 재배포(전체 전송). |
| 서버 디스크 부족 | ~1.2GB 상주. 기존 `[+] 디스크 정리` 단계로 관리. rsync `--inplace`라 전송 중 추가 공간 거의 불필요. |
| rsync 중단 | `--partial`로 부분 파일 보존, 재배포 시 이어받기. |

## 검증 (Definition of Done)

1. **무변경 재배포**: 코드 변경 없이 한 번 더 배포 → rsync `--stats`의 *Total bytes sent*가
   tar 전체 크기 대비 급감(수십 MB 수준) + `speedup` 큰 값 확인.
2. **1줄 변경 배포**: web 코드 1줄 수정 후 배포 → sent bytes가 바뀐 app layer 크기 수준인지 확인.
3. 두 경우 모두 `[9/9] health 검사` 통과 + 운영에서 실제 변경 반영 확인(chrome-devtools 또는 브라우저).
4. 첫 적용 배포는 basis가 없어 full 전송이 정상임을 인지하고, **두 번째 배포부터** 절감 측정.

## 롤백(이 변경 자체의)

deploy.sh 한 파일 수정이므로 git revert로 즉시 원복 가능. 원복 시 서버의 `REMOTE_TAR`는
방치해도 무해(다음 scp 방식과 무관). 정리하려면 `rm -f /opt/campfire/.deploy/images.tar`.
