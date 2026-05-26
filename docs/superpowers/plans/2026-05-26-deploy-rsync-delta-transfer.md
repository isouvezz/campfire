# 배포 이미지 전송 rsync 델타 전환 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `infra/deploy.sh`의 이미지 전송을 `docker save|gzip|scp|docker load`에서 무압축 `docker save` + `rsync --inplace` 델타 전송 + `docker load`로 교체해, 직전 배포 대비 바뀐 layer만 전송한다.

**Architecture:** 로컬 빌드는 그대로 두고 전송 메커니즘만 교체. 서버에 tar를 영속 보관(`/opt/campfire/.deploy/images.tar`)해 다음 배포의 rsync 델타 basis로 재사용한다. 빌드·migration·롤백·health 등 다른 단계는 무수정.

**Tech Stack:** bash, docker save/load, rsync(over ssh). 둘 다 로컬·운영(ubuntu)에 기본 설치됨.

설계 근거: `docs/superpowers/specs/2026-05-26-deploy-rsync-delta-transfer-design.md`

---

### Task 1: 전송 블록을 rsync 델타 방식으로 교체

**Files:**
- Modify: `infra/deploy.sh` (변수 정의 180–182줄 부근, trap 184줄 부근, 전송 블록 195–201줄 부근)

> 주의: `infra/deploy.sh`는 CONSTITUTION 금지 영역(Review Gate). 아래 명시된 라인 외 다른 단계는 건드리지 않는다.

- [ ] **Step 1: 변수 정의 교체 — LOCAL_TAR 무압축화 + REMOTE_TAR 영속 경로**

현재(180–182줄):
```bash
LOCAL_ENV="/tmp/campfire-deploy-env-$$"
LOCAL_TAR="/tmp/campfire-images-$$.tar.gz"
REMOTE_TAR="/tmp/campfire-images.tar.gz"
```
교체:
```bash
LOCAL_ENV="/tmp/campfire-deploy-env-$$"
LOCAL_TAR="/tmp/campfire-images.tar"             # 무압축 — rsync 델타 매칭을 위해 gzip 제거. 매 배포 덮어씀
REMOTE_TAR="/opt/campfire/.deploy/images.tar"    # 서버 영속 — 다음 배포 rsync 델타 basis
```

- [ ] **Step 2: trap의 임시 파일 정리 대상 유지(REMOTE는 제외)**

현재(184줄)는 그대로 둔다(LOCAL_ENV·LOCAL_TAR만 정리, REMOTE_TAR은 영속이라 정리 대상 아님):
```bash
trap 'rm -rf "$LOCKDIR" 2>/dev/null; rm -f "$LOCAL_ENV" "$LOCAL_TAR" 2>/dev/null' EXIT
```
변경 없음 확인만 한다. `$LOCAL_TAR` 변수가 새 무압축 경로를 가리키므로 정리는 그대로 유효.

- [ ] **Step 3: 전송 블록 교체 — save(무압축) + rsync + load(tar 보존)**

현재(195–201줄):
```bash
echo "  ✓ 로컬 빌드 완료 — 압축 + 전송..."
docker save docker-web:latest docker-api:latest docker-admin:latest | gzip -1 > "$LOCAL_TAR"
TAR_SIZE=$(du -h "$LOCAL_TAR" | cut -f1)
echo "  • tar 크기: $TAR_SIZE — scp 시작"
scp "$LOCAL_TAR" "$SSH_USER@$SERVER_IP:$REMOTE_TAR"
ssh "$SSH_USER@$SERVER_IP" "gunzip -c $REMOTE_TAR | docker load && rm -f $REMOTE_TAR"
echo "  ✓ 빌드 + 전송 완료"
```
교체:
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
핵심 차이:
- `gzip -1 > "$LOCAL_TAR"` → `docker save ... -o "$LOCAL_TAR"`(무압축).
- `scp` → `rsync --inplace --partial -z --stats`. `--inplace`로 제자리 갱신(다음 델타 basis 유지), `-z`로 델타만 압축, `--stats`로 전송 바이트 로깅.
- `mkdir -p`로 서버 `.deploy` 디렉터리 보장.
- `gunzip -c | docker load && rm -f` → `docker load -i`(압축 해제 불필요 + **tar 삭제 안 함**, 다음 basis로 보존).

- [ ] **Step 4: 빌드 단계 주석 갱신(176줄 "매 배포마다 full image 전송" 문구)**

현재(176줄):
```bash
#   - 매 배포마다 full image 전송 (~500-700MB gzip)
```
교체:
```bash
#   - rsync 델타 전송: 직전 배포 tar를 basis로 바뀐 layer만 전송(REMOTE_TAR 영속)
```

- [ ] **Step 5: 문법 검증**

Run: `bash -n infra/deploy.sh`
Expected: 출력 없음(exit 0). 문법 오류 시 해당 라인 보고.

- [ ] **Step 6: 인자 가드 동작 확인(회귀 방지)**

Run: `bash infra/deploy.sh 2>&1 | head -1`
Expected: `infra/deploy.sh: line 9: 1: 사용법: ./deploy.sh <SERVER_IP>` (SERVER_IP 누락 가드가 그대로 동작).

- [ ] **Step 7: 커밋**

```bash
git checkout -b fix/deploy-rsync-delta
git add infra/deploy.sh
git commit -m "fix(deploy): 이미지 전송을 scp full→rsync 델타로 전환

docker save(무압축) + rsync --inplace로 직전 배포 tar 대비 바뀐 layer만 전송.
REMOTE_TAR을 /opt/campfire/.deploy에 영속 보관해 다음 배포 델타 basis로 재사용.
빌드·migration·롤백·health 단계 무수정.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
git checkout main && git merge --ff-only fix/deploy-rsync-delta
git push origin main
git branch -d fix/deploy-rsync-delta
```

---

### Task 2: 배포 실행 + 델타 절감 실측 (검증)

**Files:** 없음(운영 검증). 설계 DoD의 "두 번째 배포부터 절감 측정" 절차.

> 이 작업은 운영 배포를 수반하므로 사용자 승인 후 실행한다. deploy.sh는 sandbox 해제 필요, 로컬 Docker 엔진 의존(memory `reference_deploy_execution`).

- [ ] **Step 1: 1차 배포(basis 생성)**

Run: `bash infra/deploy.sh 152.70.246.166`
Expected: `✅ 배포 완료` + `✓ health 통과`. 이번엔 서버에 basis가 없어 rsync가 전체 전송됨(정상). `--stats`의 *Total bytes sent*가 tar 크기에 근접.

- [ ] **Step 2: 무변경 2차 배포(델타 효과 측정)**

Run: `bash infra/deploy.sh 152.70.246.166`
Expected: `✅ 배포 완료` + `✓ health 통과`. `--stats` 로그에서:
- *Total bytes sent* 가 tar 전체(~1.2GB) 대비 **수십 MB 수준으로 급감**.
- *speedup* 값이 크게(수십~수백) 표시.
무변경이라 layer가 동일 → 베이스·앱 layer 모두 매칭되어 거의 전송 안 됨.

- [ ] **Step 3: 절감 결과 보고**

`--stats`의 sent/total/speedup 수치를 사용자에게 보고. 절감이 미미하면(예: tar 바이트 불안정으로 매칭 실패) spec의 Option B(셀프호스팅 레지스트리) 승급을 제안.

---

## Self-Review

**1. Spec coverage:**
- 무압축 save + 영속 REMOTE_TAR + rsync `--inplace`/`--stats` + `docker load -i`(rm 제거) → Task 1 Step 1·3 ✓
- 빌드/migration/롤백/health 무수정 → Task 1 범위 제한 명시 ✓
- 검증(무변경 재배포 sent 급감, health 통과) → Task 2 ✓
- 에러 처리(최초 full 전송, /tmp 소거, 손상 fail-fast) → 설계대로 코드가 자연 처리(mkdir -p, set -e, 영속 경로). 별도 코드 불필요.

**2. Placeholder scan:** TBD/TODO 없음. 모든 코드 블록 완전.

**3. Type consistency:** 변수명 `LOCAL_TAR`/`REMOTE_TAR`/`LOCAL_ENV`가 Task 전반 일관. rsync 플래그 spec과 동일.

라인 번호는 현 시점 기준이며, 구현 시 실제 파일에서 해당 코드 문자열로 매칭한다.
