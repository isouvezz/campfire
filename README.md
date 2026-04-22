# Project Docs — 사용 가이드

이 디렉토리는 AI 자율 개발 에이전트 운영을 위한 거버넌스 문서 세트입니다.
Phase 0(Week 0) 단계에서 프로젝트 오너가 먼저 갖춰야 하는 초안들입니다.

## 파일 구성

```
project-docs/
├── CLAUDE.md                  # AI 에이전트 진입점 (세션 시작 시 읽음)
├── CONSTITUTION.md            # 불변 최상위 규칙 (가장 중요)
├── CONVENTIONS.md             # 코딩 규칙
├── ROADMAP.md                 # 전체 작업 경로
├── WORKLOG.md                 # 일일 작업 로그 (AI가 갱신)
├── ESCALATION.md              # 블로킹 이슈 채널
├── .github/
│   └── pull_request_template.md
└── docs/
    └── adr/
        ├── TEMPLATE.md        # ADR 템플릿
        └── 001-monorepo-turborepo.md  # 첫 ADR 샘플
```

## 문서 간 관계

```
CLAUDE.md (입구)
    ├─ CONSTITUTION.md (절대 규칙)
    ├─ ROADMAP.md (무엇을 언제)
    ├─ CONVENTIONS.md (어떻게)
    ├─ docs/adr/ (왜 이렇게 결정했나)
    ├─ WORKLOG.md (어디까지 했나)
    └─ ESCALATION.md (뭐가 막혔나)
```

- **CLAUDE.md**: AI의 첫 진입점. 다른 문서들로 안내.
- **CONSTITUTION.md**: 최상위 규칙. 프로젝트 오너만 수정.
- **ROADMAP.md**: 작업 순서. 각 체크박스 = 1 PR.
- **CONVENTIONS.md**: 코드 작성 규칙. AI 일관성 확보용.
- **ADR**: 기술 결정 기록. 새 세션의 AI가 과거 맥락을 이해하는 수단.
- **WORKLOG.md**: AI가 매일 갱신. 오너가 30초 만에 현황 파악.
- **ESCALATION.md**: AI가 막히면 기록, 오너가 응답.

## 다음 할 일 (우선순위 순)

### 이번 주 (Week 0)

1. **이 초안들을 리포지토리에 복사** (1시간)
   - 새 GitHub 리포 생성
   - 이 디렉토리 내용을 리포 루트에 복사
   - 초기 커밋

2. **프로젝트 맥락에 맞게 수정** (2~3시간)
   - `CLAUDE.md`의 "Project Overview" 섹션 실제 요구사항 반영
   - `CONSTITUTION.md`의 Review Gate 경로 확정
   - `ROADMAP.md`의 Phase 1 Week별 작업 목록 재검토
   - `CONVENTIONS.md`의 디렉토리 구조 최종 확정

3. **PRD 작성** (반나절, `docs/prd.md`)
   - 대화에서 논의된 "채팅 + 화상 + 메타버스 탭" 구조 기반
   - 수강생·강사 사용자 스토리
   - 핵심 기능 우선순위

4. **아키텍처 문서 작성** (반나절, `docs/architecture.md`)
   - 시스템 구성도
   - 데이터 흐름도
   - 배포 아키텍처

5. **핵심 ADR 3~4개 작성** (1일)
   - ADR-001: 이미 샘플 제공됨
   - ADR-002: 인증 방식
   - ADR-003: 실시간 통신 스택
   - ADR-004: 화상 미디어 서버 선택

6. **이해관계자 인터뷰** (3~5일)
   - 강사 2명, 수강생 3명
   - 30분씩
   - 결과를 `docs/research/interviews.md`에 정리

### Week 1 시작 전

- [ ] 리포지토리 초기화 완료
- [ ] 위 문서 전부 작성 완료
- [ ] 재헌님이 함께 작업할 팀원 1명 확정
- [ ] AI 에이전트 첫 세션 투입 (CLAUDE.md 읽기부터)

## 문서 유지보수 원칙

- **CONSTITUTION.md**: 오너만 수정. 변경 시 모든 팀원에게 공지.
- **CONVENTIONS.md**: 규칙 예외가 3회 이상 발생하면 갱신 검토.
- **ADR**: 한 번 `Accepted` 되면 수정 금지. 뒤집으려면 새 ADR로 Supersede.
- **ROADMAP.md**: Phase 단위로 크게 갱신. 작은 변경은 지양.
- **WORKLOG.md**: AI가 일일 갱신. 오너는 읽기만.
- **ESCALATION.md**: AI가 기록, 오너가 응답. 해결된 건은 `Resolved` 섹션으로 이동.

## 주의사항

이 문서들은 **초안**입니다. 실제 사용 전에:

1. 프로젝트 맥락에 맞지 않는 부분을 수정
2. 팀원들과 리뷰
3. 첫 2주 운영 후 회고하며 갱신

특히 **CONSTITUTION의 Review Gate 영역**은 프로젝트마다 다릅니다. 어떤 코드가 "사람이 반드시 봐야 하는지" 초기에 명확히 정의하는 것이 자율 에이전트 방식의 성패를 좌우합니다.

## 참고

- 이 문서 구조는 2026년 4월 기준 agentic coding 모범 사례를 반영
- Claude Code에 최적화됨 (다른 AI 에이전트 도구에도 적용 가능)
- 프로젝트 진행하며 이 가이드 자체를 개선할 수 있음
