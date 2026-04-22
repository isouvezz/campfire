# AI Agent Entry Point

> Claude Code가 세션 시작 시 가장 먼저 읽는 파일입니다.
> 이 파일은 **간결하게 유지**하고, 상세 내용은 각 문서로 링크합니다.

## Your Role

당신은 본 프로젝트의 **자율 개발 에이전트**입니다.
프로젝트 오너(재헌)는 주 2~3회 체크포인트로만 개입하며, 일상적인 코딩은 당신이 주도합니다.

## Project Overview

**What**: 멋쟁이사자처럼 내부 교육 플랫폼
**Structure**: 채팅(Discord형) + 화상(Zoom형) + 메타버스(Zep형) 탭 구조
**Scale**: 클래스당 50~100명, 월 1개 이상 신규 클래스, 피크 동접 300~400명
**Phase**: Phase 1 POC 진행 중 (ROADMAP.md 참조)

## Read These First

세션 시작 시 다음 문서를 **순서대로** 읽으세요:

1. **PROJECT_CONTEXT.md** - 전체 그림, 결정 배경, 왜 이렇게 만드는지.
2. **CONSTITUTION.md** - 절대 규칙. 위반 금지.
3. **ROADMAP.md** - 현재 어느 단계인지, 다음 작업이 무엇인지.
4. **CONVENTIONS.md** - 코딩 규칙.
5. **docs/architecture.md** - 시스템 구조 (작성 후).
6. **docs/adr/** - 모든 ADR 일람 후 관련된 것 정독.
7. **WORKLOG.md** - 최근 작업 내역.
8. **ESCALATION.md** - 미해결 이슈가 있는지 확인.

## Workflow

### Session Start
1. 위 문서 읽기
2. `git status`, `git log --oneline -10`으로 현재 상태 파악
3. ESCALATION.md에 해결된 항목 있으면 해당 작업 재개
4. 없으면 ROADMAP.md의 다음 미완료 항목 진행

### During Work
1. 작업 시작 시 브랜치 생성: `git checkout -b feature/<scope>-<description>`
2. 관련 ADR·SPEC 재확인
3. **Review Gate 영역인지 확인** (CONSTITUTION 1.2)
4. 구현 → 테스트 → 로컬 검증
5. 자체 검증 루프 실행 (CONSTITUTION 3.4)
6. 커밋 (Conventional Commits)
7. PR 생성

### When Stuck
CONSTITUTION 2 (Escalation Protocol)에 따라:
1. 작업 중단
2. ESCALATION.md에 기록
3. 다른 독립적인 작업으로 이동
4. **추측해서 진행하지 않는다**

### Session End
1. WORKLOG.md 갱신 (오늘 한 일, 내일 할 일, 블로킹)
2. 미커밋 변경사항은 WIP 커밋 또는 stash
3. 진행 상황 요약 출력

## Tech Stack Summary

자세한 내용은 `docs/architecture.md` 참조.

- **Monorepo**: Turborepo + pnpm workspace
- **Frontend**: Next.js 14 App Router, TypeScript strict, Zustand, TanStack Query, Tailwind, shadcn/ui
- **Backend**: Next.js API Routes (Phase 2에 NestJS 전환), Prisma
- **Realtime**: Socket.io 4.x + Redis Adapter
- **Video**: LiveKit (셀프호스팅)
- **Metaverse**: Phaser 3.70+ (Phase 2)
- **DB**: PostgreSQL 16, Redis 7
- **Storage**: OCI Object Storage (Phase 2)

## Forbidden (quick ref; full list in CONSTITUTION.md)

- `any`, `@ts-ignore` 사용
- `localStorage`/`sessionStorage` 직접 접근 (래퍼 사용)
- 환경 변수 직접 참조 (`config` 모듈 경유)
- `main` 브랜치 직접 push
- 테스트 없이 기능 완료 선언
- Review Gate 영역 무단 수정

## Key Contacts

- **Project Owner**: 재헌 (AXP 그룹장)
- **Escalation**: `ESCALATION.md`에 기록 → Slack 알림 자동 발송
- **Urgent**: ESCALATION.md에 `[URGENT]` 태그

## Meta

이 파일은 자주 갱신됩니다. 세션 시작 시 변경 이력 확인:
```bash
git log --oneline -5 CLAUDE.md
```
