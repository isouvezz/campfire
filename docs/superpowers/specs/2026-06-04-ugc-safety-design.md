# Campfire UGC 안전 기능 (신고·차단·약관) 설계

**작성일**: 2026-06-04
**목적**: Apple App Store 가이드라인 1.2(Safety: User-Generated Content) + Google Play UGC 정책을 충족해 iOS/Android 앱 심사를 통과한다. 채팅 등 사용자 생성 콘텐츠 앱의 필수 안전장치(신고·차단·약관)를 구현한다.

## 배경 & 접근

Apple 1.2 풀 요건(필터·신고·24h 처리·차단·약관)은 주로 **불특정 다수가 가입해 낯선 사람과 섞이는 공개 소셜앱** 기준이다. 캠프파이어는 **초대(enrollment) 전용·클래스 스코프·라운지 비활성·DM은 같은 클래스 접점 필요**한 닫힌 조직 플랫폼으로, 슬랙/Teams와 같은 범주다. 따라서 **슬랙형 경량 접근**(관리자 모더레이션 + 신고→관리자 라우팅 + 약관)으로 충족한다.

- **공개 소셜앱급(디스코드)** 풀 구현은 과함 → 채택 안 함
- 콘텐츠 사전 필터(욕설 등)는 신고+모더레이션으로 대체(슬랙형) → 범위 밖
- 심사 노트에 "초대 전용·클래스 스코프 닫힌 교육 플랫폼, 관리자 모더레이션" 명시로 경량 트랙 근거 제공

## 범위

**포함**: ① 신고(메시지·유저) + 모더레이터 처리 화면 ② 차단(단방향 숨김 + DM 차단) ③ 약관(신규 초대 가입 시 동의)
**제외(YAGNI)**: 콘텐츠 사전 필터 / 양방향 차단 / 기존 유저 약관 재동의 모달 / 라운지(비활성) / 크로스클래스(DM 이미 클래스 게이트)

## 데이터 모델 (Prisma)

```prisma
enum ReportTargetType { MESSAGE USER }
enum ReportReason { SPAM HARASSMENT INAPPROPRIATE OTHER }
enum ReportStatus { PENDING RESOLVED DISMISSED }

model Report {
  id              String           @id @default(uuid())
  reporterId      String           @map("reporter_id")
  reporter        User             @relation("ReportReporter", fields: [reporterId], references: [id], onDelete: Cascade)
  targetType      ReportTargetType @map("target_type")
  targetUserId    String           @map("target_user_id")          // 신고 대상 유저(메시지 신고 시 작성자)
  targetUser      User             @relation("ReportTargetUser", fields: [targetUserId], references: [id], onDelete: Cascade)
  targetMessageId String?          @map("target_message_id")        // 메시지 신고 시
  classId         String           @map("class_id")                 // 모더레이션 컨텍스트(라우팅)
  reason          ReportReason
  note            String?          @db.VarChar(500)
  status          ReportStatus     @default(PENDING)
  resolvedById    String?          @map("resolved_by_id")
  resolutionNote  String?          @map("resolution_note") @db.VarChar(500)
  createdAt       DateTime         @default(now()) @map("created_at")
  resolvedAt      DateTime?        @map("resolved_at")

  @@index([classId, status])
  @@index([targetUserId])
  @@map("reports")
}

model UserBlock {
  id        String   @id @default(uuid())
  blockerId String   @map("blocker_id")
  blocker   User     @relation("BlockBlocker", fields: [blockerId], references: [id], onDelete: Cascade)
  blockedId String   @map("blocked_id")
  blocked   User     @relation("BlockBlocked", fields: [blockedId], references: [id], onDelete: Cascade)
  createdAt DateTime @default(now()) @map("created_at")

  @@unique([blockerId, blockedId])
  @@index([blockerId])
  @@map("user_blocks")
}

// User 모델 추가 필드
//   termsAcceptedAt DateTime? @map("terms_accepted_at")
//   termsVersion    String?   @map("terms_version")
//   + 위 relation 역참조들
```

## 기능 1: 신고 (Report)

**처리 주체**: 클래스 매니저(`isManagementRole`) + 글로벌 ADMIN. 24시간 내 처리(운영).

**진입점**:
- 메시지 액션 메뉴(데스크톱 ⋯ 툴바 / 모바일 롱프레스, `MessageList.tsx`)에 "신고" 추가 → 사유 선택 모달 → 제출(targetType=MESSAGE, targetMessageId, targetUserId=작성자, classId)
- 멤버 메뉴(`MemberPanel.tsx` ⋯)에 "신고" 추가 → 사유 선택 → 제출(targetType=USER)
- 본인 신고 불가, 중복 신고는 허용하되 동일 (reporter, targetMessage) 최근건 dedupe 권장

**처리 화면**: `ClassSettingsModal`에 신규 **"신고함" 탭**(매니저·ADMIN 가시)
- PENDING 신고 목록: 신고 대상(메시지면 내용·작성자, 유저면 대상), 신고자, 사유, 시각
- 액션: **메시지 삭제**(기존 삭제 API 재사용) / **사용자 강퇴**(기존 kick 재사용) / **처리완료(RESOLVED)** / **기각(DISMISSED)**
- 글로벌 ADMIN: 전 클래스 신고 열람(쿼리에서 classId 제한 해제 또는 admin 전용 진입)

**API**:
- `POST /api/v1/reports` — body `{ targetType, targetUserId, targetMessageId?, classId, reason, note? }`. 인증 필수, classId enrollment 확인(또는 DM 분기). 201
- `GET /api/v1/reports?classId=&status=PENDING` — 매니저/ADMIN만. 신고 목록 + 대상 메시지 내용 join
- `PATCH /api/v1/reports/:id` — `{ status, resolutionNote? }` 처리. 매니저/ADMIN만

## 기능 2: 차단 (단방향 숨김 + DM 차단)

차단은 **차단자 기준으로만** 적용한다. 차단당한 쪽(blocked)은 영향 없음(차단자 메시지 계속 봄, 차단당한 사실 노출 안 함).

**진입점**:
- 멤버 메뉴 → "차단" / "차단 해제"
- 메시지 메뉴 → "이 사용자 차단"
- 설정(`ProfileSettingsModal` 또는 별도) → **차단 목록** 조회/해제

**효과(차단자 입장)**:
1. **채팅 기록(REST)**: 메시지 조회 라우트가 `userId notIn (blockedIds)` 로 차단 대상 메시지 제외. blockedIds는 요청자의 UserBlock에서 조회
2. **실시간(소켓)**: 채널 룸 브로드캐스트는 그대로 두고, **클라이언트가 수신 메시지에서 차단 대상 작성자 필터**(클라이언트가 자기 차단 목록 보유). → Socket room/event(Review Gate) 수정 회피
3. **멘션/인앱토스트/푸시**: 서버 fanout(`apps/api` `sendPushToUsers` 인근 + 멘션 fanout)에서 *수신자가 발신자를 차단했으면 해당 수신자 skip*. DND 필터와 동일 패턴
4. **DM**: 차단당한 사람이 차단자에게 **DM 전송 시 서버가 거부**(403). 기존 DM 스레드는 차단자 화면에서 숨김(REST 필터로 커버)

**API**:
- `POST /api/v1/blocks` — `{ blockedId }`. 본인/이미차단 가드. 201
- `DELETE /api/v1/blocks/:userId` — 차단 해제
- `GET /api/v1/blocks` — 내 차단 목록(설정 화면용)
- 차단 목록은 클라이언트 부팅 시(init) 함께 내려 소켓 필터에 사용

## 기능 3: 약관 (신규 초대 가입 시 동의)

- **초대 수락 UI**(`/invitations/[token]/accept` 대응 프론트)에 **"이용약관 및 커뮤니티 가이드라인에 동의합니다" 필수 체크박스** 추가 → 미체크 시 가입 버튼 비활성
- 수락 API에서 동의 시 `User.termsAcceptedAt = now()`, `termsVersion` 기록
- **`/terms` 정적 페이지**: 금지행위(괴롭힘·욕설·불법·스팸 등) + **무관용 정책** + 신고/차단 사용법 + 운영 연락처(지원 이메일). 설정·푸터·초대 화면에서 링크
- 기존 유저: 재동의 모달 **없음**(신규 초대자만) — 결정됨

## 권한 요약

| 동작 | 권한 |
|---|---|
| 신고 생성 | 로그인 유저(본인 제외) |
| 신고 조회/처리 | 클래스 매니저 + 글로벌 ADMIN |
| 차단/해제 | 본인(누구나 자기 차단목록 관리) |
| 메시지 삭제·강퇴(처리액션) | 기존 권한 규칙 재사용 |

## ⚠️ Review Gate / 마이그레이션

- **Prisma 마이그레이션**(`reports`·`user_blocks` 테이블 + `users.terms_accepted_at`·`terms_version`)은 CLAUDE.md 금지영역 → **오너 승인(ESCALATION) 후 적용**. 워크트리엔 DB 없으므로 `prisma migrate diff`로 마이그레이션 파일 오프라인 생성
- 소켓은 **클라이언트 필터 위주**로 설계해 Socket room/event 수정 최소화. 푸시/멘션 fanout 서버 변경은 기존 `sendPushToUsers` 차단 체크 추가 수준(DND 필터와 동형)

## 테스트

- **단위**: 신고 생성/권한/검증, 신고 처리 상태전이, 차단 시 메시지 조회 제외(query where), DM 전송 차단 가드, 푸시/멘션 fanout에서 차단 수신자 skip, 약관 동의 기록
- **클라이언트**: 소켓 수신 메시지 차단 필터, 차단 목록 init 로딩
- **수동(실기기/TestFlight·내부테스트)**: 신고→모더레이터 큐 노출, 차단→상대 메시지 사라짐·DM 거부, 초대 가입 시 약관 체크 게이트

## 빌드 순서 (구현 플랜용)

1. 데이터 모델 + 마이그레이션(승인 게이트)
2. 차단 백엔드(blocks API + 메시지조회 필터 + DM 가드 + fanout skip) → 차단 UI(멤버/메시지 메뉴 + 설정 목록 + 소켓 클라 필터)
3. 신고 백엔드(reports API) → 신고 UI(메시지/멤버 메뉴 + 사유 모달) → 신고함 탭(처리 화면)
4. 약관(/terms 페이지 + 초대 수락 체크 + termsAcceptedAt 기록)
