# Overnight Audit-and-Improve Loop — Design

**Date**: 2026-05-08
**Author**: 재헌 + Claude (brainstorming)
**Status**: Draft (awaiting user spec review)

## §0. Goal

캠프파이어 코드베이스 전체 기능을 밤(약 22~23시) ~ 다음 날 출근 직전까지 자율적으로 점검·점수화·보완하는 루프를 운영한다. 사람의 개입 없이 도메인별 품질 메트릭을 측정하고, 점수가 목표 미만인 도메인을 수정한 뒤 재측정하여, 모든 도메인이 목표에 도달하면 목표를 +5점 상향하고 계속 돈다.

## §1. Summary (한 줄)

캠프파이어 코드베이스를 6~8개 도메인으로 나눠 매 iteration마다 객관 메트릭(70%) + Claude rubric(30%)으로 점수화하고, 점수 < 목표인 도메인을 자율 수정·검증·commit하는 ralph fresh-context 루프. 시간(출근 전) 또는 quota 소진까지 무한히 돌며, 모든 도메인이 목표 점수 도달 시 목표를 +5점 자동 상향.

## §2. Brainstorming Decisions (Q1~Q6 결정사항 요약)

| # | 결정 | 선택 |
|---|------|------|
| Q1 | 점검 방식 | **C. 하이브리드** (객관 70% + 주관 30%) |
| Q2 | 수정 권한 범위 | **B. 코드 품질 + 명확한 버그** (auth/DB/socket-room/livekit/payments 차단) |
| Q3 | PR 전략 | **B. 도메인 영역별 PR + ralph 자동 draft 생성** |
| Q4 | 기능 단위 | **C. 도메인 영역 단위** (6~8개) |
| Q5 | 메트릭 도구 | **B. 미디엄** (lint+typecheck+coverage + Playwright DOM/콘솔 + bundle size) |
| Q6-1 | 운영 시간 | **C. 출근 전까지 계속** (10h+) |
| Q6-2 | 청구 방식 | **B. 현재 Claude Code 구독 그대로** (quota 소진 시 종료 수용) |
| Q6-3 | 종료 조건 | 시간 기반 종료. 점수 도달 시 목표를 +5 상향하고 계속 |

## §3. Architecture

### 3.1 Loop Mode

**ralph fresh-context** (ralph-loop-setup `--next` 디폴트 모드).

매 iteration이 새 `claude` CLI subprocess로 spawn되어 컨텍스트가 깨끗한 상태로 시작. 이전 iteration의 실패/오염은 휘발되고, 학습은 git-tracked 파일(`plans/guardrails.md`, `plans/scoreboard.json`)로만 영구화된다.

이 선택의 이유:
- 30+ iteration 운영 시 same-session은 컨텍스트 누적으로 토큰 비용 폭발
- 매 iteration의 출발점이 동일 → 재현 가능성 높음
- 메모리 `feedback_root_cause_first` 정신 — 깨끗한 상태에서 root cause 봐야 함

### 3.2 Iteration Body

각 iteration의 Claude는 다음 단일 작업을 수행:

1. `plans/scoreboard.json` 읽기 → 모든 도메인 현재 점수와 목표 점수 확인
2. 가장 점수가 낮은 도메인 1개 선택 (`currentScore < targetScore` 우선; 모두 도달 시 가장 낮은 도메인)
3. `plans/domains/<domain>.md` 읽기 → 도메인 정의, 관련 파일 목록, 금지 영역
4. 도메인 코드 분석 후 1~3개 수정사항 계획
5. 수정 적용 (Edit/Write 툴)
6. `./scripts/audit/run.sh <domain>` 실행 → 객관 점수 재산출
7. `pnpm verify` 실행 → lint+typecheck+test
8. **commit gate** — `pnpm verify` 통과 AND `scripts/audit/run.sh` exit 0 (점수 ↑) 둘 다 만족 시에만 `git add -p` + commit. 하나라도 실패 시 `git restore .`로 변경 롤백.
9. `plans/scoreboard.json` 업데이트 (시계열 append)
10. 도메인 점수 ≥ 목표 도달이면서 그 도메인 PR이 아직 없음 → `gh pr create --draft`
11. 모든 도메인 점수 ≥ 목표 도달 → 모든 도메인 `targetScore` += 5 (cap 100)

### 3.3 State Layout

```
plans/
├── scoreboard.json          # 도메인별 점수 시계열
├── domains/
│   ├── auth.md              # 도메인 정의 (사람이 한 번 검토)
│   ├── chat.md
│   ├── dm.md
│   ├── livekit.md
│   ├── admin-classes.md
│   ├── admin-users.md
│   ├── admin-monitoring.md
│   └── broadcast.md
├── guardrails.md            # ralph가 학습한 "하지 말 것" (append-only)
└── progress.md              # iteration별 한 줄 로그

scripts/
├── ralph/                   # ralph-loop-setup이 깐 파일들
│   ├── ralph.sh             # 메인 루프 (fresh-context)
│   ├── ralph-status.sh
│   ├── ralph-stop.sh
│   └── runs/<run-id>/
└── audit/                   # 본 설계로 추가하는 점수 산출
    ├── run.sh               # 도메인 1개 점수 산출 entry
    ├── score.ts             # 메트릭 → 가중합
    ├── playwright-probe.mjs # navigate + DOM + 콘솔 에러
    ├── visual-diff.mjs      # baseline 대비 screenshot diff
    └── bundle-extract.mjs   # 도메인별 chunk size

.claude/
├── commands/
│   ├── ralph-loop.md        # /ralph-loop 시작 명령
│   └── ralph-cancel.md
├── hooks/
│   └── stop-hook.sh         # same-session 모드용 (이번 디자인은 fresh라 미사용)
└── ralph-loop.local.md      # 진행 상태 (gitignore)
```

### 3.4 Critical Design Choices

1. **점수 산출은 Claude 밖에서**. `scripts/audit/run.sh`가 객관 메트릭을 결정. Claude는 결과만 읽음. "Claude가 자기 코드 자기 채점" 위험 차단.
2. **scoreboard.json은 git tracked**. 매 iteration이 commit하므로 다음 fresh 세션이 점수 시계열을 이어받음.
3. **검증 실패 시 자동 git restore**. commit은 검증 통과한 변경만 진입. 거짓 promise 차단.
4. **도메인 1개 = PR 1개 평생**. 첫 목표 도달 시 1회 생성. 그 이후 같은 도메인 추가 수정은 같은 PR에 commit 누적.

## §4. Domain Definitions (잠정 8개)

| ID | 도메인 | 포함 영역 | 핵심 페이지 |
|----|--------|-----------|-------------|
| `auth` | 로그인/세션 | `apps/{web,admin}/src/app/login`, `packages/shared/auth/*` | `/login` |
| `chat` | 클래스 채팅 | `apps/web/src/app/(chat)/channels/**`, Socket.io 클라이언트 | `/channels/[classId]/[channelId]` |
| `dm` | DM | `apps/web/src/app/(chat)/dm/**`, DM 사이드바 | `/dm/[channelId]` |
| `livekit` | 화상 | LiveKit 컴포넌트·페이지·hooks | (페이지 없으면 컴포넌트 단위) |
| `admin-classes` | 관리자 클래스/그룹 | `apps/admin/src/app/classes/**` | `/admin/classes` |
| `admin-users` | 관리자 사용자 | `apps/admin/src/app/users/**` | `/admin/users` |
| `admin-monitoring` | 관리자 모니터링/감사 | `apps/admin/src/app/{audit,monitoring,client-log,recordings}/**` | `/admin/monitoring` |
| `broadcast` | 공지/방송 | `apps/admin/src/app/broadcast/**` + 공지 채널 코드 | `/admin/broadcast` |

**정의 검토 절차**: 사람이 implementation phase 직전에 8개 `plans/domains/<id>.md`를 30분 검토 → 잘못 매핑된 파일 수정 → ralph 시작.

## §5. Scoring Pipeline (`scripts/audit/run.sh <domain>`)

도메인 1개당 다음을 순서대로 실행:

```bash
# 1. 정적 분석 (도메인 관련 파일에 한정)
pnpm --filter <pkg> lint --format=json    > /tmp/<dom>-lint.json
pnpm --filter <pkg> typecheck             > /tmp/<dom>-tsc.txt
pnpm --filter <pkg> test --coverage --json > /tmp/<dom>-cov.json

# 2. 런타임 (dev server 필요, 이미 떠 있으면 재사용)
node scripts/audit/playwright-probe.mjs <domain>
# → 도메인 핵심 페이지 navigate, DOM snapshot, console error 수집
# → /tmp/<dom>-runtime.json

# 3. Visual regression
node scripts/audit/visual-diff.mjs <domain>
# → 이전 baseline screenshot vs 현재
# → /tmp/<dom>-visual.json

# 4. Bundle size
pnpm --filter <pkg> build > /tmp/build.log
node scripts/audit/bundle-extract.mjs <domain>
# → 도메인 라우트 chunk size
# → /tmp/<dom>-bundle.json

# 5. 합산
node scripts/audit/score.ts <domain>
# → plans/scoreboard.json append
# → exit 0 (점수 ↑) 또는 1 (점수 ↓ 또는 동일)
```

### 5.1 Weighting

| 메트릭 | 비중 | 100점 만점 기준 |
|--------|------|-----------------|
| typecheck errors | 25% | 0개 = 100, 그 후 -10/error |
| lint errors | 15% | 0개 = 100, error -5, warning -2 |
| runtime console errors | 25% | 0개 = 100, -20/error |
| test coverage | 15% | 90%↑ = 100, 선형 비례 |
| visual diff | 10% | 0% diff = 100, -1/% (단 의도된 변경 시 baseline 갱신) |
| Claude rubric | 10% | 5개 항목 평균 ×10 (네이밍/분리/에러메시지/중복/주석) |
| **합계** | **100%** | |

### 5.2 Subjective Score (Claude rubric)

매 iteration의 Claude가 도메인 코드 일부를 샘플링해 다음 5개 항목 0~10점 채점 후 평균 → ×10:

1. **네이밍 일관성** — 변수/함수명이 도메인 어휘와 일치하는가
2. **컴포넌트 분리 적정성** — 한 파일이 너무 많은 책임을 지지 않는가
3. **에러 메시지 사용자 친화성** — try/catch의 메시지가 실제로 도움 되는가
4. **코드 중복도** — 같은 패턴이 3곳 이상 반복되는가
5. **주석 품질** — WHAT 설명 주석은 감점, WHY 설명 주석은 가점

## §6. Modification Permission Matrix (Q2=B 구체화)

| 영역 | 자동 수정 | GH Issue 이관 | 절대 금지 |
|------|---------|--------------|----------|
| ESLint warning/error 수정 | ✅ | | |
| TypeScript 에러 수정 | ✅ | | |
| 죽은 코드/import 정리 | ✅ | | |
| 네이밍·주석 정리 | ✅ | | |
| a11y 속성 추가 (alt, aria-*) | ✅ | | |
| loading/empty/error state UI 추가 | ✅ | | |
| try/catch 추가, 에러 바운더리 추가 | ✅ | | |
| 같은 파일 내 함수 분리/리팩터 | ✅ | | |
| 새 unit test 추가 | ✅ | | |
| 새 Playwright E2E 추가 | ✅ | | |
| API 응답 status code 변경 | | ✅ | |
| 컴포넌트 props 시그니처 변경 (다른 파일 영향) | | ✅ | |
| Prisma schema/migrations | | | ✅ |
| Socket.io room/event 이름 | | | ✅ |
| LiveKit token/webhook 시그니처 | | | ✅ |
| NextAuth 코어 설정 | | | ✅ |
| `.env*`, `docker-compose*.yml`, `deploy.sh` | | | ✅ |
| `prisma/seed.ts` | | | ✅ |

GH Issue 이관 시 label: `ralph-found`, `needs-human`. body에 도메인, 발견 메트릭, 권장 조치 자동 작성.

## §7. PR Auto-Generation (Q3=B 구체화)

도메인이 처음 목표 점수에 도달한 시점에 ralph가 1회 생성:

```
Title: "ralph: <domain> overnight audit"
Status: draft
Body:
  - 시작 점수 / 현재 점수 / 처리 iteration 수
  - 메트릭 변화 표 (typecheck/lint/console/coverage before-after)
  - 변경 요약 (ralph가 매 commit마다 append)
  - 검증 결과 (pnpm verify ✅, audit run.sh ✅)
```

PR body는 도메인이 추가 수정될 때마다 ralph가 갱신 (`gh pr edit --body`). 도메인의 `targetScore`가 80→85→90으로 상향되어도 같은 PR에 누적.

**불변 규칙**:
- 모든 PR은 `--draft` (사람 승격 전 머지 불가)
- ralph는 `gh pr merge` 권한 미부여 (자기 PR 머지 절대 X)
- 같은 도메인 추가 수정은 같은 PR에 commit 누적, body 업데이트
- 목표 점수가 80→85→90으로 상향되어도 PR은 도메인당 1개

## §8. Safety & Termination

### 8.1 종료 조건

| 조건 | 동작 |
|------|------|
| 시각이 `STOP_AT` 초과 | 현재 작업 commit 후 graceful exit |
| Claude CLI quota 에러 | `progress.md`에 기록 후 종료 |
| `--max-iterations 200` 도달 | 종료 (10h × 7~10min/iter ≈ 60~85회 예상치 초과) |
| ESCALATION 트리거 | 즉시 중단 |

`STOP_AT` 산정: 사용자가 ralph 시작 시 시간 명시 (예: `--stop-at 07:00`). 미지정 시 시작 시각 + 10h. 사용자는 매번 본인 출근 시각에 맞춰 명시하는 것을 권장.

### 8.2 무한 루프 방지

- 같은 도메인 5회 연속 점수 ↓ → `skip: true` 처리, `guardrails.md`에 SIGN 추가
- 같은 파일 3회 연속 수정 후 점수 정체 → 도메인의 `noFurtherEdits` 리스트에 추가
- 모든 도메인이 `skip: true` → 종료

### 8.3 ESCALATION 트리거

ralph가 다음 중 하나 만나면 즉시 중단 + `ESCALATION.md`에 `[URGENT]` 기록 (CONSTITUTION 2):

- 같은 도메인 10회 연속 점수 ↓
- `pnpm verify` 5회 연속 실패
- git working tree 모순 (예상치 못한 staged 변경)
- 비밀정보 패턴 commit 시도 감지

### 8.4 비밀정보 누출 방지

매 commit 전:

```bash
git diff --staged | grep -iE '(api[_-]?key|secret|password|token|bearer)' && exit 1
```

hit 시 commit 차단 + ESCALATION.md 기록.

### 8.5 브랜치 격리

ralph 시작 시 자동:

```bash
git checkout main
git pull
git checkout -b ralph/overnight-$(date +%Y%m%d)
```

main은 절대 안 건드림.

**현재 untracked 파일 처리** (Phase A에서 1회):
- `.agents/` (skill 캐시) → `.gitignore` 추가
- `skills-lock.json` (lockfile) → `.gitignore` 추가
- `.claude/settings.local.json` → 이미 일반적으로 gitignored, 확인 후 추가
- `.claude/ralph-loop.local.md` (Phase B 이후 생성) → `.gitignore` 추가

**Phase B 이후 commit 대상** (ralph 인프라):
- `.claude/commands/ralph-loop.md`, `.claude/commands/ralph-cancel.md`
- `.claude/hooks/stop-hook.sh` (fresh-context에선 안 쓰지만 setup이 만듦)
- `scripts/ralph/*.sh`
- `scripts/audit/*` (본 디자인의 추가물)
- `plans/domains/*.md`, `plans/scoreboard.json`(초기값), `plans/guardrails.md`(초기값)

### 8.6 Rollback

매 iteration의 검증(`pnpm verify` + `scripts/audit/run.sh`)이 둘 다 통과해야만 commit. 실패 시 `git restore .` 자동. 잘못 commit된 게 사후에 발견되면 사람이 PR을 close하면 됨 (브랜치 분리로 main 영향 0).

## §9. Out of Scope

명시적으로 이번 디자인에서 제외:

- ralph가 Prisma 마이그레이션 작성
- ralph가 새 API endpoint 추가
- ralph가 Socket.io 이벤트 추가
- ralph가 LiveKit room logic 변경
- ralph가 자기 PR 머지
- 운영 서버에 직접 배포
- 매 iteration마다 운영 환경 검증 (로컬 dev server만)

## §10. Success Criteria

이 루프가 "잘 돈다"의 정의:

- 아침 기준 4~6개 도메인 PR이 draft 상태로 대기 중
- 각 PR은 `pnpm verify` 통과한 commit으로만 구성
- main 브랜치는 깨끗 (ralph 변경 0)
- ESCALATION.md에 신규 항목 0~1개 (드물게 1개 정도는 정상)
- 점수 시계열이 우상향 (`scoreboard.json`)
- 사람이 도메인별로 30분~1시간 리뷰 후 일부 머지/일부 반려 가능

## §11. Open Questions / Risks

- **dev server 안정성**: ralph가 10시간 띄우는 동안 dev server가 죽으면? → 대응: ralph.sh가 매 iteration 시작 시 dev server 헬스체크, 죽었으면 재시작
- **Playwright headless 환경 변동성**: 새벽에 macOS 시스템 idle 상태일 때 헤드리스 브라우저가 행 걸릴 수 있음 → 대응: 각 navigate에 30s timeout
- **subscription quota 예측 불가**: ralph가 새벽 3시에 quota 소진하면? → 받아들임. 그 시점까지 만든 PR은 살아 있음
- **점수 산출 시간이 너무 길다 → 한 바퀴 못 돔**: 본 설계 5~7min/iter 가정이 어긋나면 8개 도메인 한 바퀴도 못 돌 수 있음 → 첫 운영 후 실측으로 조정

## §12. Implementation Phases

writing-plans 스킬에서 다음을 단계별로 분해 예정:

1. **Phase A: 기반 인프라** (1~2시간)
   - `pnpm verify` 스크립트 추가
   - CLAUDE.md에 Verification commands / Definition of done 섹션 추가
   - 미커밋 파일 처리 (.gitignore 추가)
2. **Phase B: ralph-loop-setup 실행** (10분)
   - `/ralph-loop-setup` 스캐폴딩
   - 생성된 hooks/commands 검토 후 본 디자인에 맞게 커스터마이즈
3. **Phase C: 점수 산출 파이프라인** (3~4시간)
   - `scripts/audit/run.sh`, `score.ts`, `playwright-probe.mjs`, `visual-diff.mjs`, `bundle-extract.mjs`
   - 도메인 1개로 dry-run 검증
4. **Phase D: 도메인 정의 8개 작성** (1시간)
   - `plans/domains/*.md` 8개 작성
   - 사람 검토 30분
5. **Phase E: 첫 dry-run** (1시간)
   - `--max-iterations 5 --dry-run`로 의미 있는 commit이 만들어지는지 확인
6. **Phase F: 첫 overnight 실전** (사용자가 kick)
   - 작은 운영 시간으로 시작 (예: 4시간)
   - 다음날 결과 보고 가드레일 보강 → 본격 운영

