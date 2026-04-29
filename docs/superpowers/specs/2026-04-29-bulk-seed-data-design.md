# Bulk Seed Data — Design

> Date: 2026-04-29
> Status: Approved
> Target: 운영 DB (152.70.246.166)

## Goal

운영 환경 실테스트를 위해 클래스/회원/채널/메시지 더미 데이터를 대량 삽입한다.
기존 `Frontend 부트캠프 7기`는 변경하지 않는다.

## Scope

### 신규 클래스 4개

| ID | 이름 | 학생수 | 일반 채널 메시지 |
| --- | --- | --- | --- |
| `cls-backend-5` | 백엔드 부트캠프 5기 | 45 | ~3,000 |
| `cls-data-3` | 데이터분석 과정 3기 | 40 | ~3,000 |
| `cls-ai-2` | AI 풀스택 2기 | 35 | ~800 |
| `cls-ux-1` | UX 디자인 부트캠프 1기 | 30 | 0 |

### 사용자 (~165명 신규)

- 클래스당 INSTRUCTOR 1 + TA 2 + STUDENT(클래스별 위 표 학생수)
- 약 15%의 학생은 다른 클래스에 추가 등록 (현실 반영)
- 비밀번호: `password123` (시드 기존 정책과 동일)
- 이메일 패턴
  - 강사: `instructor-<classCode>@likelion.org` (예: `instructor-bk5@likelion.org`)
  - TA: `ta1-<classCode>@likelion.org`, `ta2-<classCode>@likelion.org`
  - 학생: `student-bulk-NNN@likelion.org` (001부터 일렬 번호, 클래스 무관 풀)

### 채널 (각 클래스 7개)

- 텍스트: `일반`, `공지`, `질문`, `자유`, `과제`
- 음성: `강의실`, `스터디룸`
- ID 패턴: `ch-<classCode>-<channelKey>` (예: `ch-bk5-general`)
- `position`은 위 순서대로 0부터 증가

### 메시지

- 헤비 클래스(BK5/DA3) 일반 채널 = 각 ~3,000개
- AI2 일반 채널 = ~800개
- UX1 = 0개
- 분포: 최근 30일에 걸쳐, 평일 9–22시 가중 (주말은 빈도 절반)
- 발신자: 해당 클래스 enrollment 사용자 풀에서 가중 선택 (강사/TA 비율 ~15%)
- 스레드: 전체 메시지의 ~10%가 다른 메시지의 답글 (최근 24h 내 메시지를 부모로)
- 리액션: 전체 메시지의 ~5%에 1~3개 (이모지 풀: 👍 ❤️ 😂 🎉 🤔 🙌)
- 멘션: ~5% 메시지에 `@<student-name>` 형태로 이름 삽입 (Message.mentions JSON에는 빈 배열, content에 텍스트만)

### 메시지 본문 풀

50~80개의 한국어 더미 phrase를 코드 내 상수로 정의하여 셔플:
- 일상 대화 ("안녕하세요!", "오늘 강의 너무 좋았어요")
- 학습 질문 ("이 부분 어떻게 푸시나요?", "에러가 안 잡히는데 도와주세요")
- 공유/공감 ("저도 그랬어요", "이거 보세요: ...")
- 운영/공지 ("스터디 모집합니다", "오늘 7시 voice 채널에서 만나요")

내용은 자연스러운 길이 분포(20~150자)를 가지도록 섞는다.

## Architecture

### 신규 파일

1. **`prisma/seed-bulk.ts`** — 메인 삽입 스크립트
2. **`prisma/seed-bulk-cleanup.ts`** — 롤백용 (ID prefix 매칭 삭제)

기존 `prisma/seed.ts`는 보존.

### 모듈 구조 (seed-bulk.ts 내부)

```
main()
 ├─ assertConfirm()         # env guard
 ├─ parseArgs()             # --dry-run 등
 ├─ ensureUsers()           # 사용자 풀 upsert
 ├─ ensureClasses()         # 클래스 4개 upsert
 ├─ ensureEnrollments()     # 강사/TA/학생 + 중복 등록 ~15%
 ├─ ensureChannels()        # 클래스당 7개
 └─ ensureMessages()        # 채널별 메시지 카운트 0인 경우만 삽입
       ├─ generateTimestamps()  # 30일 분포
       ├─ pickAuthor()          # 가중 랜덤
       └─ insertWithThreads()   # 부모/답글, 리액션 동반
```

각 ensure 함수는 dry-run이면 카운트만 리턴, 실제는 삽입까지 수행.

### 멱등성 전략

- **사용자/클래스/채널/Enrollment**: 고정 ID prefix로 `upsert`. 재실행 시 변경 없음.
- **메시지**: ID 고정이 어려우므로 "해당 채널에 메시지가 1건 이상 있으면 skip" 가드. 즉 운영에 이미 적용된 채널은 두 번째 실행 시 메시지가 추가되지 않는다.
- **리액션**: 메시지 삽입과 함께 처음 한 번만 들어감 (메시지가 새로 들어갈 때만 발생).

### 안전 장치

1. **환경 변수 가드**:
   ```ts
   if (process.env.SEED_BULK_CONFIRM !== 'yes-production' && !args.dryRun) {
     throw new Error('SEED_BULK_CONFIRM=yes-production 환경변수 필요');
   }
   ```
2. **dry-run** (`--dry-run`): 모든 카운트만 출력, DB write 없음 (트랜잭션도 안 시작)
3. **트랜잭션 단위**: 클래스당 한 트랜잭션으로 묶어서 부분 실패 시 해당 클래스만 롤백
4. **메시지 batch insert**: `prisma.message.createMany({ skipDuplicates: true })` 청크당 200개

### 운영 적용 절차

1. 로컬에서 SSH 터널 오픈 (포트 5433):
   ```sh
   ssh -i ~/.ssh/id_rsa_pem -L 5433:127.0.0.1:5432 ubuntu@152.70.246.166 -N
   ```
2. 운영 DB password 조회 (`/opt/campfire/infra/docker/.env`의 `DB_PASSWORD`):
   ```sh
   ssh -i ~/.ssh/id_rsa_pem ubuntu@152.70.246.166 'grep DB_PASSWORD /opt/campfire/infra/docker/.env'
   ```
3. dry-run:
   ```sh
   DATABASE_URL='postgresql://campfire:<PASS>@localhost:5433/campfire' \
   pnpm tsx prisma/seed-bulk.ts --dry-run
   ```
4. 실제 적용:
   ```sh
   DATABASE_URL='postgresql://campfire:<PASS>@localhost:5433/campfire' \
   SEED_BULK_CONFIRM=yes-production \
   pnpm tsx prisma/seed-bulk.ts
   ```
5. 검증: admin UI(`/audit`, `/classes`, `/users`)에서 카운트 확인

### 검증 포인트

- 신규 클래스 4개가 admin `/classes`에 표시되는가
- 각 클래스 학생수가 30~50 범위인가
- 채널이 7개 (텍스트 5 + 음성 2)인가
- BK5/DA3 일반 채널 메시지 수 ≈ 3000, AI2 ≈ 800
- 기존 Frontend 7기 데이터 무변화 확인

### 롤백 (cleanup 스크립트)

- ID prefix 매칭으로 단계적 삭제: 메시지 → 채널 → enrollment → 채널멤버 → 클래스 → 사용자
- 외래키 의존성 순서 준수
- `--dry-run` 모드 동일 지원

## Out of Scope

- 첨부파일(Attachment) 시드 — 파일 업로드 인프라 의존
- VoiceParticipant / Attendance 시드 — 실시간 상태이며 필요시 별도
- Notification 시드 — 운영에서 자연스럽게 생성됨
- DM 채널 — 사용자 페어로 유의미하게 만들기 어려움
- 운영 외 환경 (로컬 DB) 적용 — 사용자가 명시적으로 제외 요청

## Risks

| 위험 | 완화 |
| --- | --- |
| 운영 DB 데이터 오염 | env guard + dry-run + cleanup 스크립트 |
| 메시지 중복 재삽입 | "기존 메시지 0건" 가드 |
| 외래키 위반 | 트랜잭션 + 삽입 순서(User → Class → Enrollment → Channel → Message) |
| 운영 트래픽 영향 | 새벽 시간 적용, batch insert로 부하 최소화 |
| SSH 터널 끊김 | 한 번에 끝내고, 실패 시 cleanup으로 회복 |

## Success Criteria

- `pnpm tsx prisma/seed-bulk.ts --dry-run` 카운트가 spec과 일치
- 운영 적용 후 admin UI에서 4개 신규 클래스 + 메시지 카운트 확인
- WORKLOG에 적용 일시·카운트 기록
- 기존 클래스/사용자에 부작용 없음
