# ADR-001: Monorepo 구조 (Turborepo + pnpm)

- **Status**: Accepted
- **Date**: 2026-04-22
- **Deciders**: 재헌
- **Related**: ROADMAP Phase 1 Week 1

## Context

본 프로젝트는 다음 앱·패키지를 포함합니다:
- `apps/web` (Next.js 프론트엔드)
- `apps/api` (백엔드 API)
- `packages/shared` (타입·이벤트 계약·스키마)
- `packages/ui` (공유 UI 컴포넌트)

프론트·백엔드가 같은 타입(`Message`, Socket.io 이벤트 계약 등)을 공유해야 하고, AI 에이전트가 전체 프로젝트를 하나의 컨텍스트로 파악할 수 있어야 바이브 코딩 효율이 극대화됩니다.

## Options Considered

### Option A: Turborepo + pnpm workspace
- 설명: Turborepo로 빌드·테스트 파이프라인 오케스트레이션, pnpm workspace로 의존성 관리
- 장점
  - 빌드 캐싱·병렬화 우수
  - pnpm의 디스크 효율, 엄격한 의존성 격리
  - Next.js·TypeScript 생태계와 궁합 좋음
  - 설정 단순, 학습 곡선 낮음
- 단점
  - Turborepo remote cache는 Vercel 종속 (셀프호스팅 가능하나 부담)

### Option B: Nx
- 설명: 풀스택 모노레포 툴링
- 장점
  - 제너레이터·스캐폴딩 강력
  - 의존성 그래프 시각화
  - 기업 규모 프로젝트 검증
- 단점
  - 설정 복잡도 높음
  - 러닝 커브 큼
  - 이 프로젝트 규모엔 오버엔지니어링

### Option C: 분리된 리포지토리 (polyrepo)
- 설명: `web`, `api`, `shared` 각각 별도 리포
- 장점
  - 팀별 독립성
- 단점
  - 타입 공유를 위한 npm publish 필요
  - AI 에이전트가 전체 맥락 파악 불가
  - 변경 영향도 추적 어려움

## Decision

**Option A (Turborepo + pnpm)** 채택.

이유:
1. AI 바이브 코딩 효율: 단일 리포에서 전체 컨텍스트 파악 가능
2. 이 프로젝트 규모(4개 앱·패키지)에 적정
3. 설정 오버헤드 최소
4. 프론트·백엔드 타입 공유 자연스러움

## Consequences

### Positive
- 타입·계약 공유가 간단 (직접 import)
- CI에서 영향받는 패키지만 선택적 빌드·테스트 가능
- PR 하나로 프론트·백엔드 동시 변경 가능

### Negative
- 리포지토리 크기 증가
- 초기 셋업에 하루 정도 투입 필요
- Turborepo remote cache 설정 필요 시 추가 작업

### Neutral
- 배포는 앱별 독립 (Dockerfile 별도)

## Implementation Notes

### 디렉토리 구조
```
/
├── apps/
│   ├── web/
│   └── api/
├── packages/
│   ├── shared/
│   └── ui/
├── turbo.json
├── pnpm-workspace.yaml
└── package.json
```

### 주요 설정 파일
- `turbo.json`: build/dev/test/lint/typecheck 파이프라인
- `pnpm-workspace.yaml`: `apps/*`, `packages/*`
- 공유 ESLint·TS 설정: `packages/config/` (추후)

### 스크립트 (루트 package.json)
- `pnpm dev`: 전체 dev 서버
- `pnpm build`: 전체 빌드
- `pnpm test`: 전체 테스트
- `pnpm --filter <name> <cmd>`: 특정 패키지

## Revisit Triggers

- 빌드 시간이 5분 초과 → remote cache 도입 또는 Nx 재검토
- 앱·패키지가 10개 초과 → Nx 재검토
- 팀이 분화되어 리포 분리 필요 시

## References

- [Turborepo Docs](https://turbo.build/repo/docs)
- [pnpm Workspace](https://pnpm.io/workspaces)
