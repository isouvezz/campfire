# Project Constitution

> 이 문서는 본 프로젝트의 **최상위 불변 규칙**입니다.
> 어떤 상황에서도 위반할 수 없으며, 다른 문서(ROADMAP, SPEC, ARCHITECTURE, ADR)와 충돌할 경우 이 문서가 우선합니다.
> 이 문서의 수정은 프로젝트 오너(재헌)만 가능합니다.

## 1. Non-Negotiable Rules

### 1.1 타입 안전성
- `any`, `unknown as X`, `@ts-ignore`, `@ts-expect-error` 사용 금지
- 부득이한 경우 `ESCALATION.md`에 기록 후 승인 대기
- 타입 단언(`as`)은 외부 라이브러리 인터페이스 어댑터에서만 허용

### 1.2 Review Gate 영역

**Tier 1 — 승인 필수 (ESCALATION.md 기록 후 대기)**
보안·데이터 무결성에 직접 영향. 반드시 프로젝트 오너 승인 후 머지:
- `apps/api/src/auth/**` - 인증·인가 **로직** (미들웨어, 토큰 검증, RBAC)
- `apps/api/src/livekit/**` - 화상 통합 (WebRTC, 토큰 생성)
- `prisma/migrations/**` - **파괴적** DB Migration (컬럼 삭제, 타입 변경, 데이터 이동)
- 보안 관련 변경 (비밀 관리, CORS, 인증 흐름)

**Tier 2 — 자율 진행 (PR 생성 → 자체 머지, WORKLOG에 기록)**
CI 통과 + 자체 검증 루프(3.4절) 통과하면 AI가 직접 머지 가능:
- `prisma/schema.prisma` - 스키마 **추가** (새 모델·필드 추가, 비파괴적 변경)
- `prisma/migrations/**` - **비파괴적** Migration (테이블·컬럼 추가)
- `packages/shared/src/contracts/**` - API 계약 추가·수정
- `apps/api/src/presence/**` - Presence 서비스
- `infra/**` - Docker Compose, 인프라 코드
- `.github/workflows/**` - CI/CD 파이프라인

### 1.3 파괴적 작업
다음 작업은 사전 승인 필수:
- 파괴적 DB Migration (컬럼 삭제, 타입 변경, 데이터 마이그레이션)
- 파일·디렉토리 삭제 (3개 이상)
- 의존성 제거 (`npm uninstall`)
- Git history 변경 (`rebase -i`, `push --force`)
- 환경 변수 삭제·이름 변경

### 1.4 테스트
- 테스트 없이 "기능 완료" 선언 금지
- 새로 추가된 공개 함수·API 엔드포인트·Socket.io 이벤트는 테스트 필수
- 기존 테스트를 비활성화(`.skip`, `.only`)하는 변경은 승인 필요

### 1.5 보안
- 비밀값(API 키, 토큰, 비밀번호)을 코드·로그에 남기지 않는다
- 환경 변수는 `config` 모듈을 통해서만 접근
- 사용자 입력은 Zod 스키마로 전량 검증
- `eval`, `Function()`, `child_process.exec`(사용자 입력 포함) 금지

### 1.6 문서화
- 새 ADR이 필요한 결정을 발견하면 코드 작성 전에 ADR 초안 작성
- 기존 ADR과 충돌하는 설계 결정 시 새 ADR 제안 (기존 ADR은 Deprecated 처리)
- `WORKLOG.md`는 매일 작업 종료 시 갱신

## 2. Escalation Protocol

다음 상황에서는 **즉시 작업을 중단**하고 `ESCALATION.md`에 기록:

1. 요구사항이 모순되거나 불명확함
2. 기존 ADR과 필연적으로 충돌하는 설계가 필요함
3. Review Gate 영역 진입
4. 기술 스파이크가 3회 이상 실패
5. 보안·성능·접근성 우려 발생
6. ADR에 명시되지 않은 중대 기술 결정 필요
7. 외부 서비스 장애·응답 없음
8. 예상치 못한 큰 범위의 리팩토링 필요 (3개 이상 모듈 영향)

기록 후 **다른 독립적인 작업으로 이동**. 블로킹 상태로 대기하지 않는다.

## 3. Working Style

### 3.1 커밋 단위
- 작은 커밋: 기능 단위, 50~300줄 이내
- 한 커밋에 여러 무관한 변경 섞지 않는다
- 리팩토링과 기능 추가는 별도 커밋

### 3.2 커밋 메시지
- Conventional Commits 준수
- 형식: `type(scope): subject`
- type: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `perf`, `style`
- 예: `feat(chat): add optimistic message send with rollback`

### 3.3 PR 정책
- 모든 변경은 PR 경유, `main` 직접 push 금지
- PR 제목은 커밋 메시지 형식 준수
- PR description 템플릿(`.github/pull_request_template.md`) 필수 작성
- CI 통과 없이 머지 금지
- **Tier 2 영역**: 자체 검증 루프(3.4) 통과 시 AI가 직접 머지 가능. WORKLOG에 기록.
- **Tier 1 영역**: ESCALATION.md에 기록 후 프로젝트 오너 머지 대기

### 3.4 자체 검증 루프
PR 생성 전 다음 체크리스트를 스스로 실행:
- [ ] `pnpm typecheck` 통과
- [ ] `pnpm lint` 통과
- [ ] `pnpm test` 통과
- [ ] 새 기능에 대한 테스트 추가됨
- [ ] 관련 문서(ADR, CONVENTIONS, README) 갱신됨
- [ ] `WORKLOG.md` 업데이트됨
- [ ] Review Gate 위반 여부 재확인

## 4. Uncertainty Handling

**불확실한 경우 추측하지 않는다.**

- 사양이 모호하면 `ESCALATION.md`에 질문 기록
- 두 가지 이상의 합리적 구현 방식이 있으면 옵션을 나열하고 권장안 제시
- "아마도 이럴 것이다"라고 가정하고 진행하지 않는다
- 다음 독립적인 작업으로 이동 후 응답 대기

## 5. Definition of Done

기능이 "완료"되었다고 선언하려면 다음을 **모두** 충족:

- [ ] 사양(SPEC, ROADMAP 해당 항목) 요구사항 만족
- [ ] 타입 안전 (`tsc --noEmit` 통과)
- [ ] 린트·포맷 통과
- [ ] 단위 테스트 작성 및 통과 (핵심 경로 커버)
- [ ] 로컬 Docker Compose 환경에서 동작 확인
- [ ] 관련 문서 갱신 (ADR, CONVENTIONS, README)
- [ ] PR 생성 및 CI 통과
- [ ] `WORKLOG.md` 반영
- [ ] Review Gate 영역 변경 시 승인 완료

## 6. Priority Order

결정 기준이 충돌할 때의 우선순위:

1. **보안** - 절대 우선
2. **데이터 정합성** - 사용자 데이터 손실 방지
3. **사용자 경험** - 명시적 사양보다 UX 원칙이 우선하는 경우 ESCALATION
4. **성능** - 목표 지표 달성
5. **개발 속도** - 위 네 가지를 훼손하지 않는 범위 내에서

## 7. Meta

- 이 문서 갱신 이력은 Git log로 관리
- 규칙 예외가 반복되면 규칙 자체를 재검토 (단, 프로젝트 오너 승인 필요)
- Constitution 위반이 발견되면 즉시 수정 PR 생성
