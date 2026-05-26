# 배포 런북 (운영)

> 세션 시작 시 배포가 필요하면 이 문서대로. 상세 함정은 하단 참조.

## 한 줄 요약

```bash
# 리포 루트에서, sandbox 해제 상태로:
bash infra/deploy.sh 152.70.246.166
```

- 운영: **campfire.likelion.net** (SSH 대상 IP `152.70.246.166`). `APP_URL`은 도메인이 기본값.
- 정상 소요 ~2–10분(코드만 변경 시 빠름). 9단계 + health.

## 사전 조건 (배포 전 체크)

1. `git status` — 작업 트리 깨끗(`.claude/worktrees/` untracked만 OK).
2. `docker info` 성공 — **로컬 Docker 엔진**으로 이미지를 빌드함. hang이면 `docker desktop restart` 후 재확인.
3. 배포할 커밋이 `main`에 push돼 있을 것(아래 워크플로).
4. **sandbox 반드시 해제**하고 실행(`dangerouslyDisableSandbox: true`). 안 그러면 SSH/rsync가 막혀 무한 hang + lock 점유.

## 변경 → 배포 워크플로

```bash
git checkout -b <type>/<scope>-<desc>      # main 직접 작업 금지
# ...edit...
pnpm verify                                # 또는 해당 패키지 typecheck/test
git add <files>
git commit -m "<type>(<scope>): <한글로 시작하는 subject>"   # commitlint: 대문자 라틴 시작 거부
git checkout main && git merge --ff-only <branch>
git push origin main
git branch -d <branch>
# 오너가 "배포" 지시할 때:
bash infra/deploy.sh 152.70.246.166
```

- **매 변경마다 배포 금지.** commit+push만 누적하고, 오너가 명시적으로 "배포"라고 할 때 일괄 배포.
- 커밋 메시지 끝에 `Co-Authored-By: Claude ...` 라인.

## 성공 판정 (exit code 믿지 말 것)

`deploy.sh | tee log` 형태면 tee의 exit code가 잡혀 **실패해도 0**으로 보임. 반드시 로그에서:

```
[9/9] health 검사 ... ✓ health 통과
✅ 배포 완료!
```

health 항목: critical 컨테이너 running / API 200 / Web 307 / DB ready / 분리호스트(egress·livekit) up / migration drift 없음.

## 이미지 전송이 빠른 이유 (2026-05-26~)

`[4/9]`는 scp full-tar가 아니라 **OCI-dir rsync `--checksum` 델타**. 안 바뀐 layer blob은 skip.

- 무변경 배포: 전송 ~6KB. web 코드 변경: ~90MB(web layer만, api/admin skip).
- 서버 영속 캐시: `/opt/campfire/.deploy/images` (지우지 말 것 — 다음 배포 basis).
- `[2/9]` 소스 rsync는 `--exclude='.deploy/'`로 이 캐시를 보존함.
- 추가 단축 여지: Dockerfile layer 분리(백로그) — `docs/superpowers/specs/2026-05-26-deploy-rsync-delta-transfer-design.md`.

## 롤백

`[3.5]`가 배포 전 `pre-deploy.sh`로 이전 이미지 `:previous` 태그 보존 + DB 스냅샷. 문제 시 그 태그로 복구.

## 함정 / 트러블슈팅

| 증상 | 원인 / 조치 |
|------|------------|
| 무한 hang + 이후 배포 차단 | sandbox 켠 채 실행. tree kill 후 `rm -rf /tmp/campfire-deploy.lock.d` |
| `[4/9]` 빌드 실패 | 로컬 Docker 엔진 hang. `docker desktop restart` → `docker info` OK 후 재배포 |
| "다른 deploy.sh 진행 중" | stale lock. `cat /tmp/campfire-deploy.lock.d/pid`로 확인 후 정리 |
| 매번 이미지 전부 전송 | `.deploy/` 캐시가 지워졌는지 확인(`[2/9]` exclude 누락 회귀) |
| commit 실패(subject) | commitlint이 대문자 라틴 시작 거부 → 한글로 시작 |

금지 영역(무단 수정 금지, Review Gate): `deploy.sh`·Prisma migrations·NextAuth core·Socket.io room/event·LiveKit token/webhook·`.env`.
