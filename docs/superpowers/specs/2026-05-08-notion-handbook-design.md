# Spec: Campfire 운영·인프라·개발 핸드북 (Notion)

- **Date**: 2026-05-08
- **Status**: Approved (브레인스토밍 합의)
- **Owner**: AI 에이전트 (Claude)
- **Reviewers**: 재헌
- **Notion 부모 페이지**: [Campfire](https://www.notion.so/likelion/Campfire-35a44860a4f480269129da2d418b6266)

## 1. Why

운영 시작 직전 시점. 실무자(LiveKit·SFU 같은 화상 스택을 모르는 사람 포함)가 Notion만 보고 운영·인프라·개발을 수행할 수 있도록 핸드북 정리. GitHub 저장소(`PROJECT_CONTEXT.md`, ADR, RUNBOOK_*) 내용은 결정 배경 깊이 자료로 두고, Notion은 **운영 중에 즉시 참조해서 행동할 수 있는 정보**만 담는다.

## 2. 콘텐츠 정책 (B 정책 — 운영 + 핵심 한 줄)

| 항목 | 정책 |
| --- | --- |
| 첫 등장 용어 | 1~2줄 설명. 예: `SFU = 1명 영상을 N명에게 그대로 forwarding하는 중계 서버` |
| "왜 이 사양" | 한 줄. 예: `Chrome+ffmpeg가 CPU 무거워서 SFU와 분리` |
| 본문 | 표·체크리스트·명령어 위주 |
| 배경 | 페이지당 최대 3~5줄 |
| 깊이 | 깊은 결정 배경은 GitHub ADR 링크로 위임 |
| 갱신 책임 | 사람이 갱신 (자동화는 백로그) |

**유지 금지 패턴** (이전 4페이지에서 발견된 안티패턴):
- "왜 만들었는가" 같은 product-history 톤 — 운영에 무관
- ADR 결정 과정 reproduce — GitHub에 이미 있음
- "Phase 1 → 2 → 3" 같은 product roadmap 반복 — 백로그 페이지에만

## 3. 페이지 트리 (11페이지, 평면 구조)

부모 `Campfire`의 children으로 평면 배치. 페이지 안 분할은 H2/H3 heading으로 충분.

| # | 제목 | 분량 | 핵심 |
| --- | --- | --- | --- |
| 1 | 시작하기 (5분 onboarding) | 짧음 (≤500단어) | 인덱스 + 현재 상태 + 첫 30분 체크리스트 |
| 2 | 시스템 한눈에 | 중 (700~1000단어) | 호스트 3대 구조도, 자동녹화 흐름, 채팅 흐름. **LiveKit/SFU 1줄 정의 여기서만** |
| 3 | 인프라 인벤토리 | 중 (표 위주) | 호스트별 IP·사양·컨테이너·포트, 보안그룹, 네트워크 |
| 4 | 배포 절차 | 중 | deploy.sh 흐름, rollback, OCI 백업·복구 |
| 5 | 운영 점검 체크리스트 | 짧음 | 일/주/월 단위 점검 |
| 6 | 장애 대응 Runbook | 길음 (1500+) | 알림 → 트리아지 → 호스트별·서비스별 대응 |
| 7 | 모니터링 가이드 | 중 | Grafana 대시보드·Prometheus 메트릭·Alertmanager rule |
| 8 | 운영 함정 모음 | 길음 | 16개 함정 + 회복 패턴 (sed -i bind-mount, 호스트 분리 누수 등) |
| 9 | 시스템 설정 키 사전 | 짧음 | system_settings 8개 키 의미·기본값·변경 영향 |
| 10 | 개발 워크플로 | 중 | 브랜치/PR/Review Gate Tier 1·2/spec→plan→subagent |
| 11 | 백로그 & 결정 필요 항목 | 짧음 | 도메인·TLS·Slack 알림·Phase 3 항목 |

## 4. 페이지별 콘텐츠 outline

### 1. 시작하기
- 5분 요약 (1줄)
- 누가 사용하는가 (수강생/강사/조교/운영자 — 1줄씩)
- 규모 (50~100명·동시 3~4강의·피크 300~400)
- 현재 상태 (✅ Phase 2 완료 / 🟡 운영 시작 직전 / blocker 2개 1줄)
- 외부 자원 링크 (GitHub, web URL, Grafana, admin)
- 역할별 추천 읽기 순서 표
- 첫 30분 체크리스트 5항목

### 2. 시스템 한눈에
- 큰 그림 다이어그램 (3 호스트, 사용자 진입 경로)
- 용어 사전 (WebRTC·SFU·LiveKit·Egress·simulcast·socket.io·Redis Adapter·Prisma·OCI·Prometheus·Grafana — 1줄씩)
- 자동 녹화 흐름 (10단계 시퀀스)
- 채팅 흐름 (5단계 시퀀스)
- 데이터 모델 핵심 7테이블 표 (`users`/`classes`/`enrollments`/`channels`/`messages`/`recordings`/`system_settings`)
- 두 종류 권한 (global_role vs enrollments.role)

### 3. 인프라 인벤토리
- 호스트 3대 표: 이름·IP·사양·역할·SSH 접근
- 컨테이너 인벤토리: 호스트별 컨테이너 목록·이미지·포트·역할
- 네트워크: VCN(10.0.1.0/24), security list 룰 표
- 도메인·TLS 현황 (현재 self-signed + IP, 결정 필요 — 백로그 11번 링크)
- Terraform 사용법 (1단락) + lifecycle.ignore_changes 패턴 한 줄 설명

### 4. 배포 절차
- deploy.sh 단계 8개 표 (각 단계 의미)
- 평소 배포 (NO_CACHE 미사용, 2~3분)
- NO_CACHE=1 사용 시점 (3가지)
- pre-deploy.sh, health-check.sh, rollback.sh 역할 표
- 백업 (cron 매일 18:00 → OCI staging) — RUNBOOK_BACKUP 링크
- DB 복구 절차 (4단계)

### 5. 운영 점검 체크리스트
- 매일 1회: health-check.sh 자동 결과 확인, alertmanager 인박스, grafana CPU/load
- 주 1회: 백업 cron 동작 확인 (`ls -lt /opt/campfire/backups/`), DB 백업 OCI 객체 확인
- 월 1회: 복구 훈련 (restore on test container), prometheus targets 점검
- 점검 후 기록 위치 (별 노션 페이지? 또는 GitHub WORKLOG)

### 6. 장애 대응 Runbook
- 시나리오별 대응:
  - **알림이 왔을 때 트리아지** (severity별, 첫 5분 절차)
  - **api 컨테이너 다운**
  - **livekit-1 호스트 다운**
  - **egress-1 호스트 다운**
  - **DB 슬로우 쿼리**
  - **webhook 미도달** (sed -i drift 케이스 포함)
  - **자동 녹화 실패 (egress aborted)** — Sprint 2 누락 ws_url 사례
  - **HTTPS / WebRTC 카메라 안 켜짐** — TLS 문제
- 각 시나리오: 증상 → 점검 명령어 → 원인 후보 → 복구 단계
- Rollback 결정 기준 + 절차 (RUNBOOK_ROLLBACK 링크)
- 비상 access (admin 계정·postgres 직접·redis 직접 — 명령어)

### 7. 모니터링 가이드
- Grafana 접속 (URL, 로그인)
- 핵심 대시보드 3~4개 (어떤 패널을 봐야 하는가)
- Prometheus 메트릭 카탈로그 (jobs: campfire-api, livekit, node-exporter×3, cadvisor×3)
- 핵심 메트릭 표 (`process_resident_memory_bytes`, `node_load5`, `livekit_*`, `campfire_*` — 의미·정상범위)
- Alertmanager rules 표 (현재 등록된 rule + severity + 임계값)
- Loki 로그 검색 한 줄 가이드
- 부하 테스트 결과 요약 (3줄, 자세한 건 GitHub `docs/loadtest-results-2026-05-08.md` 링크)

### 8. 운영 함정 모음
메모리 `reference_prod_deploy_pitfalls.md`의 16개 함정을 운영 입장 표로:

| # | 함정 | 증상 | 예방·복구 |
|---|---|---|---|

함정 1~16 + 본 세션에서 추가한 함정 (sed -i inode drift, 호스트 분리 누수). 각 함정에 짧은 본문 + 발생 사례 1줄.

### 9. 시스템 설정 키 사전
| key | 기본값 | 의미 | 변경 영향 | 변경 방법 |
|---|---|---|---|---|

8개 키 (`auth.maxLoginAttempts`, `livekit.maxParticipants`, `recording.enabled`, `site.allowedFileTypes`, `site.maxMessageLength`, `site.maxUploadSize`, `maintenance_mode`, `max_members_per_class`).

각 키별:
- DB 컬럼 (`system_settings.value`)
- 코드 read 위치 (`apps/{web|admin}/src/lib/system-settings.ts`)
- admin 화면 노출 여부 (`apps/admin/src/app/settings/page.tsx`)
- 변경 즉시 반영 vs 컨테이너 재시작 필요

### 10. 개발 워크플로
- 모노레포 구조 (apps×3, packages×2, infra)
- 로컬 개발 (Homebrew 의존성, `pnpm dev` 흐름)
- 컨벤션 (CONVENTIONS.md 핵심 5줄)
- Review Gate Tier 1·2 표
- PR 워크플로:
  1. 이슈/ESCALATION 기록
  2. ADR 필요 여부 판단
  3. spec → plan → subagent 흐름 (이번 핸드북도 이 패턴)
  4. PR 생성 + 자체 검증 (typecheck/lint/test)
  5. Tier 2면 자체 머지, Tier 1이면 ESCALATION
- 비밀값·환경변수 다루기 (config 모듈 경유)

### 11. 백로그 & 결정 필요 항목
- 운영 시작 BLOCKER 2개 표 (도메인+TLS, Alertmanager Slack)
- 운영 시작 직후 follow-up 4개
- Phase 3 백로그 (redundancy, OCI Vault, Real Chrome client 부하, 외부 generator host 등)
- 미해결 함정 (rollback livekit/nginx 미커버 등)
- 새 작업 추가 절차 1줄

## 5. 작업 흐름

1. **기존 4페이지 cleanup**
   - 노션 API의 archive 옵션이 MCP 도구에 없음 → 각 페이지의 본문을 비우고 제목을 `[DEPRECATED — 새 핸드북 참조]`로 변경
   - 사용자에게 노션 UI에서 4개 페이지 trash 처리 요청 (마지막 단계)

2. **subagent-driven 병렬 작성**
   - 5개 그룹으로 분할 (general-purpose subagent):
     - **Group A**: 1, 2 (시작하기·시스템 한눈에 — 긴밀한 의존성)
     - **Group B**: 3, 5, 9 (인프라 인벤토리·점검·시스템 설정 — fact-heavy, 표 위주)
     - **Group C**: 4, 6 (배포·Runbook — 절차·트러블슈팅)
     - **Group D**: 7, 8 (모니터링·운영 함정)
     - **Group E**: 10, 11 (개발 워크플로·백로그)
   - 각 subagent에게 전달할 컨텍스트:
     - 본 spec 파일 경로
     - 페이지별 outline (위 §4)
     - Notion 부모 페이지 ID: `35a44860a4f480269129da2d418b6266`
     - 콘텐츠 정책 §2
     - 자료원: `docs/architecture.md`, `docs/adr/`, `docs/loadtest-results-2026-05-08.md`, `docs/RUNBOOK_BACKUP.md`, `prisma/schema.prisma`, 메모리 `reference_prod_deploy_pitfalls.md`, 인프라 호스트 정보 등
   - subagent는 `mcp__notion__notion-create-pages`로 자기 그룹 페이지 작성
   - 작성 후 작성한 페이지 ID·URL을 마스터에 보고

3. **부모 페이지 인덱스 작성**
   - subagent 모두 완료 후
   - 부모 `Campfire` 페이지 본문에 11페이지 링크 인덱스 + 짧은 환영 문구 + 사용자에게 trash 처리 부탁할 4페이지 명시

4. **최종 점검**
   - 11페이지 fetch로 누락·오타·링크 깨짐 확인
   - 사용자에게 트리 URL 보고

## 6. Out of scope

- 노션 자동 갱신 (CI 연동) — 백로그 페이지에만 기록
- 사용자 권한·공유 정책 변경 — likelion 워크스페이스 정책 그대로
- 모바일 앱 / LMS 연동 등 Phase 3 항목

## 7. Success criteria

- 11페이지 모두 작성 완료, 부모 페이지 인덱스에서 모두 도달 가능
- LiveKit·SFU 모르는 신규 실무자가 1·2번 페이지 30분 읽으면 시스템 동작 원리 이해 가능
- 운영 중 알림이 왔을 때 6번 페이지에서 5분 내 첫 대응 절차 도달 가능
- 모든 페이지가 콘텐츠 정책 §2 준수 (배경 5줄 이내, 표·명령어 위주)

## 8. 위험·완화

| 위험 | 완화 |
| --- | --- |
| subagent 5개 톤 불일치 | 각 subagent에 동일한 §2 정책 + outline §4 스니펫 명시 전달. 마스터가 작성 후 점검 |
| Notion API rate limit | subagent당 페이지 ≤3개. 100% 병렬 시도 시 일시 실패 가능, 필요시 재시도 |
| 4페이지 cleanup 누락 | 마지막 보고에서 사용자에게 명시적으로 4 페이지 ID 알려주고 trash 부탁 |
| spec과 실제 콘텐츠 괴리 | 각 subagent가 spec §4의 자기 페이지 outline 그대로 따르도록 강제 |

## 9. 작성 결과 (2026-05-08 완료)

부모 Campfire 페이지 (https://www.notion.so/35a44860a4f480269129da2d418b6266) 아래 11페이지 작성·인덱스 적용 완료.

| # | 제목 | URL |
| --- | --- | --- |
| 1 | 시작하기 (5분 onboarding) | https://www.notion.so/35a44860a4f48189b6e4ffcd3ea6ffde |
| 2 | 시스템 한눈에 | https://www.notion.so/35a44860a4f481928ed5e62c54c18ad2 |
| 3 | 인프라 인벤토리 | https://www.notion.so/35a44860a4f4819a86f2f9483ee158b3 |
| 4 | 배포 절차 | https://www.notion.so/35a44860a4f481b0a5a7cc4142c0d83d |
| 5 | 운영 점검 체크리스트 | https://www.notion.so/35a44860a4f48157900fe01086043a63 |
| 6 | 장애 대응 Runbook | https://www.notion.so/35a44860a4f481bf8ca3e245fd44e23a |
| 7 | 모니터링 가이드 | https://www.notion.so/35a44860a4f481e191e0f1f7c2b02e8b |
| 8 | 운영 함정 모음 | https://www.notion.so/35a44860a4f48122b8c7df70775bda95 |
| 9 | 시스템 설정 키 사전 | https://www.notion.so/35a44860a4f4816caf90c76185e83e40 |
| 10 | 개발 워크플로 | https://www.notion.so/35a44860a4f48110be23c5805580b063 |
| 11 | 백로그 & 결정 필요 항목 | https://www.notion.so/35a44860a4f481a5a5b0c5ded7f4dc9d |

작성 흐름:
1. 기존 4페이지 deprecate-mark (이전 세션 잘못 작성분 — 사용자 trash 예정)
2. 5 subagent 병렬 dispatch (Group A~E)
3. spec compliance review subagent로 일괄 점검 — Critical 0, Major 2건(egress-1 사설 IP 모순, web-1 컨테이너 카운트), Minor 3건 발견
4. fix subagent로 5건 일괄 정정
5. 부모 페이지에 인덱스 + page tag로 children 보존
