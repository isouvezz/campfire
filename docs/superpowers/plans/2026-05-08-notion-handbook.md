# Campfire Notion 운영 핸드북 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Notion 부모 페이지 `Campfire` 아래에 11페이지 운영 핸드북을 작성한다. LiveKit 모르는 실무자도 보고 행동할 수 있는 톤(B 정책 — 운영 + 핵심 한 줄).

**Architecture:** 5개 subagent를 병렬 dispatch해 페이지 그룹별 작성. 각 subagent는 fresh context로 시작해 본 plan의 task에 명시된 prompt만으로 자기 그룹의 페이지를 Notion API로 직접 작성. 마스터는 task 사이에 콘텐츠 검증.

**Tech Stack:** Notion MCP (`mcp__notion__notion-create-pages`, `notion-fetch`, `notion-update-page`), 자료원으로 GitHub `docs/`, `prisma/schema.prisma`, 메모리 `reference_prod_deploy_pitfalls.md`.

**Spec:** `docs/superpowers/specs/2026-05-08-notion-handbook-design.md` — 모든 task가 이 spec의 §2(콘텐츠 정책)·§4(페이지별 outline)를 그대로 따라야 한다.

**Notion 부모 페이지 ID:** `35a44860a4f480269129da2d418b6266`

---

## File Structure

본 작업은 코드 변경이 거의 없고 Notion 콘텐츠 작성이 주. 파일 변경:

- Modify: `docs/superpowers/specs/2026-05-08-notion-handbook-design.md` — 작성된 페이지 ID·URL을 spec 끝에 추가 기록 (Task 7)
- Modify: `WORKLOG.md` — session 16-36 항목 추가 (Task 7)

본 plan과 spec은 이미 `docs/notion-handbook-spec` 브랜치에 커밋됨. 작업 완료 후 main으로 squash merge.

---

## Common subagent prompt template

각 Task 1~5의 subagent에게 동일한 prefix 전달 (각 task에는 prefix + 자기 그룹 outline):

```
당신은 Campfire 운영 핸드북의 Notion 페이지를 작성하는 전담 작성자입니다.

## 사용 가능 도구
- mcp__notion__notion-create-pages — 페이지 생성
- mcp__notion__notion-fetch — 작성 후 검증
- 일반 Read/Grep/Bash — 자료 점검 (특히 docs/architecture.md, docs/adr/, prisma/schema.prisma)

## 콘텐츠 정책 (B 정책)
- 첫 등장 용어: 1~2줄 설명 (예: "SFU = 1명 영상을 N명에게 그대로 forwarding하는 중계 서버")
- "왜 이 사양": 한 줄 (예: "Chrome+ffmpeg가 CPU 무거워서 SFU와 분리")
- 본문은 표·체크리스트·명령어 위주
- 배경은 페이지당 최대 3~5줄
- "왜 만들었는가" / product history / Phase roadmap 같은 톤 금지 — 운영에 무관
- 깊은 결정 배경은 GitHub ADR 링크로 위임 (`https://github.com/likelion-simu/campfire/blob/main/docs/adr/<file>.md` 형식)

## 부모 페이지 ID
35a44860a4f480269129da2d418b6266

## 자료원 (자유롭게 Read·Grep으로 참조)
- 본 spec: docs/superpowers/specs/2026-05-08-notion-handbook-design.md
- 시스템 구조: docs/architecture.md
- ADR: docs/adr/001~007
- 부하 결과: docs/loadtest-results-2026-05-08.md
- 백업 절차: docs/RUNBOOK_BACKUP.md
- DB 스키마: prisma/schema.prisma
- 운영 함정 16개: /Users/simu/.claude/projects/-Users-simu-Documents-workspace-GitHub-campfire/memory/reference_prod_deploy_pitfalls.md
- 인프라 호스트 정보 (요약):
  - web-1: 152.70.246.166 (사설망 10.0.1.187), 2 OCPU/12GB, 컨테이너: web/api/admin/postgres/redis/nginx/prometheus/grafana/alertmanager/loki/promtail/cadvisor/node-exporter
  - livekit-1: 140.238.4.244 (사설망 10.0.1.188), 16 OCPU/64GB, 컨테이너: livekit/cadvisor/node-exporter
  - egress-1: 146.56.163.144 (사설망 10.0.1.189?, 정확 IP는 prometheus targets에서 확인), 24 OCPU/32GB, 컨테이너: egress/cadvisor/node-exporter
  - Redis는 web-1, postgres도 web-1, OCI Vault/Instance Principal 미사용 상태 (.env 기반)

## 출력
mcp__notion__notion-create-pages 호출로 자기 그룹의 페이지를 부모 35a44860a4f480269129da2d418b6266 아래에 직접 생성. 작성 후 mcp__notion__notion-fetch로 자기 페이지 1개 무작위 샘플 fetch해 콘텐츠 정상성 확인. 마지막에 작성한 페이지 목록(번호·제목·ID·URL)을 보고.

## 톤 체크리스트 (작성 후 자가 점검)
- [ ] 페이지 본문에 "왜 이 프로젝트를 만들었는가" 같은 product history 없음
- [ ] 첫 등장 용어가 모두 1~2줄로 설명됨 (또는 2번 페이지로 위임)
- [ ] 표·체크리스트·명령어 비중 ≥ 60%
- [ ] 페이지당 배경(서두) 5줄 이내
- [ ] 깊은 배경은 ADR 링크로 위임됨

작성 시작.
```

---

## Task 0: 기존 4페이지 deprecate-mark

**Files:**
- Notion 페이지 4개 (update_page replace_content + properties.title)

**대상 페이지 ID** (이전 세션에서 잘못 만들어진 페이지):
- `35a44860-a4f4-81ff-a1f2-fd34ebbf9f7f` (제목: 0. 시작하기 — 5분 온보딩)
- `35a44860-a4f4-8101-949b-e6433e7a932a` (제목: 1. 솔루션 개요)
- `35a44860-a4f4-8165-ac92-f899bcf09b32` (제목: 2. 아키텍처 이해하기)
- `35a44860-a4f4-8194-abec-d779293f418a` (제목: 9. 로드맵 & 백로그)

- [ ] **Step 0.1: 4개 페이지 각각 update_page 호출**

각 페이지에 다음 호출 (page_id만 다름):

```json
{
  "page_id": "<위 ID>",
  "command": "replace_content",
  "properties": { "title": "[DEPRECATED — 새 핸드북 참조]" },
  "new_str": "이 페이지는 구버전입니다. 부모 페이지 Campfire의 새 11페이지 트리를 참조하세요.\n\n사용자 trash 처리 부탁드립니다.",
  "icon": "🗑️"
}
```

- [ ] **Step 0.2: 검증**

부모 페이지를 fetch해 4개 children의 제목이 `[DEPRECATED — 새 핸드북 참조]`로 시작하는지 확인.

```
mcp__notion__notion-fetch { id: "35a44860a4f480269129da2d418b6266" }
```

기대 출력: 4개 children 모두 [DEPRECATED] prefix.

---

## Task 1: Group A — 페이지 1, 2 작성 (시작하기·시스템 한눈에)

**의존성:** Task 0 완료 후

**페이지 1: 시작하기 (5분 onboarding)** — outline (spec §4):
- 5분 요약 (1줄)
- 누가 사용하는가 (수강생/강사/조교/운영자 — 각 1줄)
- 규모 (50~100명·동시 3~4강의·피크 300~400)
- 현재 상태 (✅ Phase 2 완료 / 🟡 운영 시작 직전 / blocker 2개 1줄)
- 외부 자원 링크 (GitHub: `https://github.com/likelion-simu/campfire`, web URL: `https://152.70.246.166`, Grafana: `https://152.70.246.166/grafana/`, admin: `https://152.70.246.166/admin/`)
- 역할별 추천 읽기 순서 표 (운영자/인프라/개발자/기획)
- 첫 30분 체크리스트 5항목

**페이지 2: 시스템 한눈에** — outline (spec §4):
- 큰 그림 다이어그램 (3 호스트, 사용자 진입 경로) — ASCII
- 용어 사전 표 (WebRTC·SFU·LiveKit·Egress·simulcast·socket.io·Redis Adapter·Prisma·OCI·Prometheus·Grafana·Alertmanager — 각 1줄)
- 자동 녹화 흐름 (10단계 시퀀스)
- 채팅 흐름 (5단계)
- 데이터 모델 핵심 7테이블 표 (`users`/`classes`/`enrollments`/`channels`/`messages`/`recordings`/`system_settings` — 의미·핵심 컬럼·인덱스)
- 두 종류 권한 비교 표 (`users.global_role` vs `enrollments.role`)

- [ ] **Step 1.1: subagent 호출 (general-purpose)**

위 Common prefix + 다음 task 추가 prompt:

```
## 작성 대상
페이지 1 "시작하기 (5분 onboarding)" + 페이지 2 "시스템 한눈에"
(spec §4의 1·2번 outline 그대로)

페이지 1은 짧음 (≤500단어).
페이지 2는 중간 (700~1000단어). 다이어그램·표 적극 활용.

## 페이지 2의 다이어그램 가이드
ASCII 코드 블록 사용. 호스트 3대 박스 + 사용자 화살표.
spec §4 페이지 2 outline 참고.

## 페이지 2의 용어 사전 (반드시 포함)
표 형식. 각 1줄.
- WebRTC: 브라우저끼리 영상·음성을 직접 주고받는 표준 기술 (UDP 기반)
- SFU: Selective Forwarding Unit. 1명이 보낸 영상을 N명에게 그대로 전달하는 중계 서버
- MCU: Multipoint Control Unit. N명 영상을 합성해 1개로 만들어 보내는 서버 (CPU 비싸 우리 X)
- LiveKit: Go 기반 오픈소스 SFU. 셀프호스팅
- Egress: LiveKit의 녹화 워커. 가상 Chrome으로 룸을 보면서 mp4로 인코딩 후 S3 업로드
- simulcast: 발화자가 여러 화질 layer를 동시에 publish, 시청자는 자기 회선에 맞는 layer만 수신
- socket.io: 채팅·실시간 알림용 양방향 WebSocket 라이브러리
- Redis Adapter: socket.io 서버가 여러 대일 때 메시지가 모든 사용자에게 가도록 broadcast 중계
- Prisma: TypeScript용 DB ORM. PostgreSQL과 함께 사용
- OCI: Oracle Cloud Infrastructure. 우리 인프라가 올라간 클라우드
- Prometheus: 메트릭 수집 시스템 (CPU·메모리·요청 수)
- Grafana: Prometheus 데이터를 시각화하는 대시보드
- Alertmanager: 임계값 초과 시 알림 발송 (현재 'null' receiver — 백로그)
```

- [ ] **Step 1.2: 작성 후 fetch 검증**

작성된 페이지 ID 1개를 fetch해 콘텐츠가 outline대로 채워졌는지 확인.

- [ ] **Step 1.3: subagent 보고 정리**

페이지 1·2의 ID·URL·제목을 plan에 기록 (또는 별 메모).

---

## Task 2: Group B — 페이지 3, 5, 9 작성 (인프라/점검/시스템 설정)

**의존성:** Task 0 완료 후 (Task 1과 병렬 가능)

**페이지 3: 인프라 인벤토리** — spec §4:
- 호스트 3대 표 (이름·공개 IP·사설 IP·사양·역할·SSH 접근 방법)
- 컨테이너 인벤토리 (호스트별 컨테이너 목록·이미지·포트·역할)
- 네트워크 (VCN 10.0.1.0/24, Security List 핵심 룰 표 — 80/443 외부, 6379/9100/8080 사설망만, UDP 50000-60000 외부)
- 도메인·TLS 현황 — 현재 self-signed + IP, 결정 필요 (백로그 11번 링크)
- Terraform 사용법 1단락 + lifecycle.ignore_changes 한 줄

**페이지 5: 운영 점검 체크리스트** — spec §4:
- 매일 1회 체크 (health-check.sh, alertmanager 인박스, grafana CPU/load, 백업 cron 마지막 실행)
- 주 1회 체크 (백업 OCI 객체 확인, prometheus targets 점검, OPEN PR 검토)
- 월 1회 체크 (복구 훈련, 시스템 설정 일관성, 메모리 누수 검토)
- 점검 기록 위치 (현재 미정 — GitHub WORKLOG로 갈음)

**페이지 9: 시스템 설정 키 사전** — spec §4:
- 8개 키 표 (`auth.maxLoginAttempts`, `livekit.maxParticipants`, `recording.enabled`, `site.allowedFileTypes`, `site.maxMessageLength`, `site.maxUploadSize`, `maintenance_mode`, `max_members_per_class`)
- 각 키별: DB 컬럼 / 코드 read 위치 / admin UI 노출 / 변경 즉시 반영 여부
- 미사용 키 2개 (`maintenance_mode`, `max_members_per_class`) 명시 (보존 이유)

- [ ] **Step 2.1: subagent 호출**

Common prefix + 다음:

```
## 작성 대상
페이지 3, 5, 9 (spec §4 그대로).

## 페이지 3 추가 정보
- web-1 docker ps 출력은 이전 점검에서 확인됨. 14개 컨테이너 (web/api/admin/postgres/redis/nginx/prometheus/grafana/alertmanager/loki/promtail/cadvisor/node-exporter + nginx)
- livekit-1: livekit/cadvisor/node-exporter
- egress-1: egress/cadvisor/node-exporter
- 포트:
  - 외부: 80/443 (web-1 nginx), 7881/UDP 50000-60000 (livekit-1 RTC)
  - 사설망: 6379 redis, 5432 postgres, 7880 livekit (HTTP/WS), 9100 node-exporter, 8080 cadvisor, 6789 livekit prometheus
- terraform: infra/terraform/*.tf — main.tf, livekit_hosts.tf, egress_workers.tf

## 페이지 5 추가 정보
- 현재 cron:
  - 매일 18:00 UTC (03:00 KST): /opt/campfire/infra/scripts/backup-to-oci.sh (root cron)
  - 매일 03:30 KST: /opt/campfire/infra/scripts/cleanup-old-logs.sh (user cron)
- health-check.sh는 /opt/campfire/infra/scripts/ 위치. 자세한 점검 내용은 본문 inspect.

## 페이지 9 시스템 설정 정확한 read 위치
apps/web/src/lib/system-settings.ts
apps/admin/src/lib/system-settings.ts
admin UI: apps/admin/src/app/settings/page.tsx
```

- [ ] **Step 2.2: 검증·보고**

---

## Task 3: Group C — 페이지 4, 6 작성 (배포·Runbook)

**의존성:** Task 0 완료 후 (Task 1·2와 병렬 가능)

**페이지 4: 배포 절차** — spec §4:
- deploy.sh 단계 8개 표 (각 단계 의미·소요)
- 평소 배포 (NO_CACHE 미사용, 2~3분)
- NO_CACHE=1 사용 시점 3가지 (package.json 변경, Dockerfile 변경, stale 의심)
- pre-deploy.sh / health-check.sh / rollback.sh 역할 표
- 백업 cron 동작 (RUNBOOK_BACKUP 링크)
- DB 복구 절차 4단계

**페이지 6: 장애 대응 Runbook** — spec §4:
- 알림 트리아지 (severity: critical/warning/info — 첫 5분 절차)
- 시나리오 8개:
  - api 컨테이너 다운
  - livekit-1 호스트 다운 (LiveKitHostDown alert)
  - egress-1 호스트 다운 (EgressHostDown alert)
  - DB 슬로우 쿼리 (ChatMessageLatencyHigh alert)
  - webhook 미도달 (sed -i bind-mount drift 케이스 포함)
  - 자동 녹화 실패 — egress aborted "Start signal not received" (Sprint 2 ws_url 사례)
  - HTTPS / WebRTC 카메라 안 켜짐 — TLS 문제 (도메인 미정 시 발생 가능)
  - SocketConnectionsCollapse alert
- 각 시나리오: 증상 / 점검 명령어 / 원인 후보 / 복구 단계
- Rollback 결정 기준 + 절차 (RUNBOOK_ROLLBACK 링크)
- 비상 access 명령어 (admin 계정 로그인, postgres exec, redis-cli)

- [ ] **Step 3.1: subagent 호출**

Common prefix + 다음:

```
## 작성 대상
페이지 4, 6 (spec §4 그대로).

## 페이지 6의 시나리오에 포함할 실제 명령어
각 시나리오에 다음 형식 명령어 1~3개씩:
- ssh ubuntu@152.70.246.166 'docker ps --format "table {{.Names}}\t{{.Status}}"' (web-1 컨테이너 상태)
- ssh ubuntu@140.238.4.244 'sudo docker logs campfire-livekit --tail 50' (livekit-1 로그)
- ssh ubuntu@146.56.163.144 'sudo docker logs campfire-egress --tail 50' (egress-1 로그)
- docker exec campfire-postgres psql -U campfire -d campfire -c "..."
- 등 운영 점검에서 실제 사용한 명령어

## webhook drift 시나리오 (Sprint 2 회복 사례 포함)
호스트 yaml은 옳은데 컨테이너 안 yaml은 옛 값 → sed -i가 inode 갈아 bind mount stale.
점검: stat host_path와 docker exec ctr stat container_path의 Inode 비교
복구: docker compose restart <svc>

## egress aborted 시나리오 (Sprint 2 회복 사례)
증상: docker logs campfire-egress에 "Start signal not received" + "egress_aborted" code 412
원인: /opt/egress/egress-config.yaml의 ws_url이 옛 호스트 IP를 가리킴
복구: ws_url을 livekit-1 사설 IP로 변경 + docker compose restart egress
```

- [ ] **Step 3.2: 검증·보고**

---

## Task 4: Group D — 페이지 7, 8 작성 (모니터링·운영 함정)

**의존성:** Task 0 완료 후 (Task 1·2·3과 병렬 가능)

**페이지 7: 모니터링 가이드** — spec §4:
- Grafana 접속 (URL: `https://152.70.246.166/grafana/`, 로그인 정보는 .env 또는 별 안내)
- 핵심 대시보드 3~4개 (어떤 패널을 봐야 하는가)
- Prometheus 메트릭 카탈로그 (jobs: campfire-api, livekit, node-exporter×3, cadvisor×3)
- 핵심 메트릭 표 (`process_resident_memory_bytes`, `node_load5`, `livekit_node_packet_loss_total`, `campfire_chat_message_latency_ms_bucket`, `campfire_socket_connections_current`, `campfire_video_participants_current` — 의미·정상범위)
- Alertmanager rules 표 (현재 등록된 룰: ApiDown / SocketConnectionsCollapse / ChatErrorRateHigh / ChatMessageLatencyHigh / VideoParticipantsZero / LiveKitDown / LiveKitParticipantPacketLossHigh / LiveKitHostDown / LiveKitLoadHigh / LiveKitLoadCritical / EgressHostDown / EgressCapacityHigh)
- Loki 로그 검색 한 줄 가이드
- 부하 결과 요약 3줄 (자세한 건 GitHub `docs/loadtest-results-2026-05-08.md` 링크)

**페이지 8: 운영 함정 모음** — spec §4:
- 메모리 16개 함정 + 신규 2개 추가 (sed -i bind-mount inode drift, 호스트 분리 후 의존 컴포넌트 config 누수)
- 표 포맷: # / 함정 / 증상 / 예방·복구
- 각 함정에 1~2줄 본문 + 발생 사례 1줄

- [ ] **Step 4.1: subagent 호출**

Common prefix + 다음:

```
## 작성 대상
페이지 7, 8 (spec §4 그대로).

## 페이지 7의 prometheus rules 위치
infra/prometheus/rules/campfire.yml — fetch해서 rule 이름·expr·임계값 모두 가져올 것.
12개 rule 모두 표로.

## 페이지 8의 함정 자료원
파일: /Users/simu/.claude/projects/-Users-simu-Documents-workspace-GitHub-campfire/memory/reference_prod_deploy_pitfalls.md
이 파일에 함정 1~14 + 본 세션에서 추가한 15·16번까지 16개. 

각 함정 본문은 메모리 그대로가 아니라 운영자 입장 표로 재구성:
| # | 함정 | 증상 | 예방·복구 |
|---|---|---|---|

함정별 본문은 1~2줄, 발생 사례 (있으면) 1줄.

## 페이지 7의 부하 결과 요약 (3줄)
- 200명 단일 강의: livekit CPU 66%, packet loss 0% — 1건 단독 안전
- 5강의×100명 동시: livekit load 1.45/16 — 동시 5강의 안전
- 8건 동시 녹화: egress CPU 32% — 8건 capacity 정상
```

- [ ] **Step 4.2: 검증·보고**

---

## Task 5: Group E — 페이지 10, 11 작성 (개발·백로그)

**의존성:** Task 0 완료 후 (Task 1·2·3·4와 병렬 가능)

**페이지 10: 개발 워크플로** — spec §4:
- 모노레포 구조 (apps×3, packages×2, infra)
- 로컬 개발 (Homebrew 의존성, `pnpm dev` 흐름, `.env.example` 위치)
- 컨벤션 (CONVENTIONS.md 핵심 5줄: any 금지, config 모듈 경유, Zod 검증, 작은 커밋, Conventional Commits)
- Review Gate Tier 1·2 표 (CONSTITUTION 1.2)
- PR 워크플로 (5단계: 이슈/spec→plan→subagent→PR→자체 머지)
- 비밀값·환경변수 다루기 (config 모듈 경유, .env on web-1)

**페이지 11: 백로그 & 결정 필요 항목** — spec §4:
- 운영 시작 BLOCKER 2개 표 (도메인+TLS, Slack 알림)
- 운영 시작 직후 follow-up 4개 (rollback livekit/nginx 미커버, grafana 임계 튜닝, LiveKit Load alert 이미 등록 — Slack 연결만, 외부 부하 generator)
- Phase 3 백로그 (redundancy, OCI Vault, Real Chrome client 부하, NestJS 전환 보류, 모바일 앱, LMS 연동)
- 미해결 함정 (rollback 미커버 + 16개 중 자동화 미적용 항목)
- 새 작업 추가 절차 1줄

- [ ] **Step 5.1: subagent 호출**

Common prefix + 다음:

```
## 작성 대상
페이지 10, 11 (spec §4 그대로).

## 페이지 10의 자료원
- packages/shared, packages/ui 구조: 직접 ls
- CONVENTIONS.md 핵심: 그 파일에서 5줄만 추려서
- Review Gate: CONSTITUTION.md 1.2 — Tier 1/2 표 그대로

## 페이지 11의 자료원
- 운영 시작 BLOCKER: 본 세션 사용자 결정으로 도메인·Slack 보류 상태
- Phase 3: docs/architecture.md §12·13, ROADMAP.md
- 미해결 함정: reference_prod_deploy_pitfalls.md 함정 13 (rollback livekit/nginx 미커버)
```

- [ ] **Step 5.2: 검증·보고**

---

## Task 6: 부모 페이지 인덱스 + 사용자 보고

**의존성:** Task 1~5 모두 완료 후

**Files:**
- Notion 부모 페이지 `35a44860a4f480269129da2d418b6266` — update_page replace_content
- `WORKLOG.md` — session 16-36 항목 추가
- `docs/superpowers/specs/2026-05-08-notion-handbook-design.md` — 작성된 페이지 ID·URL 기록 추가

- [ ] **Step 6.1: 11페이지 ID·URL 수집**

Task 1~5 보고에서 받은 페이지 정보를 정리. 형식:

```
| # | 제목 | URL |
| --- | --- | --- |
| 1 | 시작하기 (5분 onboarding) | https://www.notion.so/... |
| ... |
```

- [ ] **Step 6.2: 부모 페이지 인덱스 작성**

`mcp__notion__notion-update-page` 호출:

```json
{
  "page_id": "35a44860a4f480269129da2d418b6266",
  "command": "replace_content",
  "properties": {},
  "new_str": "# Campfire 운영 핸드북\n\n실무자가 운영·인프라·개발에 필요한 정보를 보고 행동할 수 있도록 정리. LiveKit·SFU 같은 화상 스택을 모르는 분도 1·2번 페이지부터 30분 정도 읽으면 시스템을 이해할 수 있게 작성.\n\n## 목차\n\n| # | 페이지 | 누구에게 |\n| --- | --- | --- |\n| 1 | [시작하기 (5분 onboarding)](URL) | 모두 |\n| 2 | [시스템 한눈에](URL) | 모두 (특히 LiveKit 처음) |\n| 3 | [인프라 인벤토리](URL) | 인프라·운영 |\n| 4 | [배포 절차](URL) | 개발·인프라 |\n| 5 | [운영 점검 체크리스트](URL) | 운영 |\n| 6 | [장애 대응 Runbook](URL) | 운영·oncall |\n| 7 | [모니터링 가이드](URL) | 운영·oncall |\n| 8 | [운영 함정 모음](URL) | 운영·인프라 |\n| 9 | [시스템 설정 키 사전](URL) | 운영·개발 |\n| 10 | [개발 워크플로](URL) | 개발 |\n| 11 | [백로그 & 결정 필요 항목](URL) | 모두 |\n\n## 갱신\n\n- 코드/인프라 변경 시 수동 갱신 (자동화 백로그)\n- 자세한 결정 배경은 GitHub https://github.com/likelion-simu/campfire 의 `docs/adr/`·`docs/architecture.md`·`PROJECT_CONTEXT.md` 참조\n\n## ⚠ 정리 부탁\n\n다음 4페이지는 구버전입니다. 노션 UI에서 trash 처리 부탁드립니다:\n\n- [DEPRECATED — 새 핸드북 참조] (4 페이지)",
  "content_updates": [],
  "icon": "🔥"
}
```

(URL은 Step 6.1에서 모인 실제 URL로 치환)

- [ ] **Step 6.3: spec 파일에 작성 결과 기록 + main 머지**

`docs/superpowers/specs/2026-05-08-notion-handbook-design.md` 끝에 `## 9. 작성 결과` 섹션 추가, 11페이지 ID·URL·작성 시각 기록.

`WORKLOG.md`에 session 16-36 항목 추가:
- 11페이지 운영 핸드북 Notion 작성
- subagent-driven 5 그룹 병렬
- B 정책 (운영+핵심 한 줄)
- 기존 4페이지 deprecate-mark, 사용자가 UI에서 trash 예정

```bash
git add docs/superpowers/specs/2026-05-08-notion-handbook-design.md WORKLOG.md
git commit -m "docs(handbook): notion 11페이지 운영 핸드북 작성 (session 16-36)

5 subagent 병렬 dispatch로 부모 Campfire 페이지 아래 11페이지 작성.
B 정책 (운영+핵심 한 줄) 적용. 기존 4페이지는 deprecate-mark."
git push
gh pr create --title "docs(handbook): notion 11페이지 운영 핸드북" --body "..."
```

- [ ] **Step 6.4: 사용자 보고**

```markdown
✅ Notion 핸드북 작성 완료

**부모 페이지:** Campfire (https://www.notion.so/...)

**작성된 11페이지** + 트리:
[표]

**❗ 사용자 작업 필요:**
- 노션 UI에서 다음 4페이지 trash 처리 부탁:
  - [DEPRECATED — 새 핸드북 참조] (4건)

**다음 결정 필요 항목 (페이지 11 참조):**
- 도메인 + TLS
- Alertmanager Slack 채널
```

---

## Self-Review

**Spec coverage:** spec §3·§4의 11페이지가 모두 task에 포함됨. spec §5의 작업 흐름 (cleanup → subagent 5 → 인덱스 → 보고)이 task 0~6에 매핑됨. ✅

**Placeholder scan:**
- "..." 표기는 Common prefix 안의 자료원 위치에 있는데 실제 파일 경로 모두 명시됨. 통과.
- "URL"은 Task 6.2에서 Step 6.1 결과로 치환된다고 명시됨. 통과.

**Type consistency:** 페이지 번호 1~11, 그룹 A~E의 매핑이 §3·§4·Task 1~5에서 모두 일치. spec/plan 모두 같은 페이지 ID(`35a44860a4f480269129da2d418b6266`) 사용. ✅
