# 구조화 인라인 답장 (Discord식) — 설계 스펙

- 작성일: 2026-06-08
- 상태: 승인됨 (브레인스토밍 완료, 구현 계획 대기)
- 관련 메모리: 멘션 인프라/urlTransform, REST 경로 푸시, 채널 알림 레벨, 오프라인 Prisma 마이그레이션

## 배경 / 문제

현재 "답장"은 구조화된 참조가 아니라 **원문 앞 50자를 마크다운 인용(`> 작성자: …`)으로 본문에 붙여 보내는 텍스트 prepend 방식**이다 (`ChatPanel.tsx`).

```js
replyTo ? `> ${replyTo.userName}: ${plain(replyTo.content).substring(0, 50)}\n\n${content}` : content
```

이 구조 때문에 세 가지 문제가 동시에 발생한다.

| 증상 | 원인 |
|---|---|
| ① 원문이 많이 잘림 | 전송 시 `.substring(0,50)` 하드컷이 본문에 박힘 |
| ② 원문 클릭 점프 불가 | 인용이 평문이라 원본 `messageId` 참조가 없음 |
| ③ 원작성자 알림 없음 | 참조가 없어 "누구에게 답장인지" 식별 불가 (멘션 아니면 미발송) |

세 문제는 **하나의 근본 변경**으로 해결된다: 답장을 **구조화된 참조(`replyToId`)** 로 전환.

## 목표 (이번 스코프)

1. 답장이 원본 메시지를 **구조적으로 참조**(`replyToId`)하도록 전환
2. 메시지에 **한 줄짜리 인용 참조**를 렌더(폭 꽉 채움, 말줄임) — ① 해소
3. 인용 참조 **클릭 → 원문 위치로 점프 + 하이라이트** — ② 해소
4. 답장 시 **원작성자에게 인앱 알림 + 네이티브 푸시** — ③ 해소

## 비목표 (YAGNI)

- 기존 **스레드(`threadId`) 기능 변경 없음** — 답장(인라인)과 스레드는 공존(디스코드 모델)
- 과거 텍스트 prepend 답장(`> 작성자: …`)의 데이터 마이그레이션 없음 — 평문 그대로 보존
- 답장 체인 시각화(중첩 인용 트리) 없음 — 참조는 직속 1단계만

## 결정 사항 (브레인스토밍 확정)

- **적용 범위**: 일반 채널 + DM + 강의채팅 전부 (ChatPanel이 쓰이는 모든 곳)
- **알림 정책**: 직접 답장 = **멘션 동급**. 원작성자를 멘션 클래스 수신자로 추가하여 기존 멘션 푸시 경로를 탄다. 따라서 채널 알림레벨 게이팅도 멘션과 동일(끄기=억제, 멘션만/기본=푸시). 명시적 @멘션과 **중복 제거**, 본인 답장은 skip.
- **시각**: 디스코드식 얇은 한 줄 참조(`↪ 작성자 미리보기…`).

## 설계

### 1. 데이터 모델 (⚠️ Review Gate)

`prisma/schema.prisma` `Message`:

```prisma
replyToId String?  @map("reply_to_id")
replyTo   Message? @relation("MessageReplies", fields: [replyToId], references: [id], onDelete: SetNull)
replies   Message[] @relation("MessageReplies")
// ...
@@index([replyToId])
```

- `onDelete: SetNull` — 원문 삭제 시 답장은 보존, 참조만 끊김 → UI는 "삭제된 메시지" 표기.
- **Prisma 마이그레이션은 CONSTITUTION상 Review Gate(금지 영역)** → 오너 승인 필수. 워크트리엔 DB가 없으므로 `prisma migrate diff`로 오프라인 마이그레이션 파일 생성 후 승인받아 적용.

### 2. API

**메시지 생성 (채널/DM/강의 공통 경로)**
- 요청 바디에 `replyToId?: string` 수용.
- 검증: 원문이 (a) 존재, (b) **동일 채널**, (c) 미삭제. 위반 시 `replyToId` 무시하고 일반 메시지로 전송(에러 아님).
- 저장 시 `replyToId` 기록.

**메시지 직렬화 (DTO)**
- `replyTo` 필드 추가:
  ```ts
  replyTo: {
    id: string;
    userName: string;
    preview: string;      // 평문 1줄, 멘션 임베드→평문 환원 후 ~120자
    hasAttachment: boolean;
    isDeleted: boolean;   // 원문 deletedAt != null
  } | null
  ```
- N+1 방지: 메시지 목록 조회 시 `replyTo` 관계를 select/include로 한 번에.

**알림 (멘션 인프라 재사용)**
- `replyToId`가 있고 `parent.userId !== senderId`면, **원작성자를 멘션 클래스 수신자에 합집합**으로 추가.
- 명시적 @멘션 수신자와 **중복 제거**(원작성자가 본문에 이미 멘션됐으면 1건만).
- 기존 `dispatchMentionPush`(인앱 Notification + 네이티브 푸시, 채널 레벨 게이팅 포함)를 그대로 사용.
- 비공개 채널: 원작성자가 현재 멤버일 때만(기존 멤버 필터 재사용).
- 인앱 Notification 타입: `NotificationType`이 Prisma enum이면 `REPLY` 추가 = **추가 마이그레이션 비용** 발생. 1차에선 **기존 멘션 타입 재사용**(인박스에서 답장도 멘션처럼 표시)으로 가고, 인박스 구분이 필요하면 후속에서 enum 확장. 구현 계획에서 enum 여부 확인 후 확정. 본인 답장은 skip.

### 3. 클라이언트 UI

**전송 (ChatPanel/ChatInput)**
- 입력창 위 답장 미리보기 strip은 **이미 존재**(`replyTo` state). 전송 페이로드를 `> 텍스트` prepend → **`replyToId` 전달**로 교체. `substring(0,50)` 제거.

**메시지 렌더 (MessageItem/MessageList)**
- `msg.replyTo`가 있으면 본문 위에 **한 줄 인용 참조** 렌더:
  - 형태: `↪ {작성자} · {preview…}` — muted 색, `truncate`로 한 줄 폭 꽉 채움.
  - `hasAttachment`면 📎 표기, `isDeleted`면 `↪ 삭제된 메시지`(회색, 클릭 불가).
- 클릭 → **원문 점프**: 기존 `targetMessageId` + `scrollNonce` + `useMessages.loadContext`(화면 밖이면 주변 로드) + 스크롤·하이라이트 파이프라인 재사용.

### 4. 점프 (기존 인프라 재사용)

`useMessages.loadContext` + `MessageList`의 `targetMessageId`/`scrollNonce`/하이라이트는 이미 알림·퍼머링크 클릭에 사용 중. 인용 참조 클릭을 동일 트리거에 연결만 한다(신규 점프 로직 없음).

## 엣지 케이스

- 본인 메시지에 답장 → 자기 알림 X.
- 전송 시점에 원문 이미 삭제 → 참조 없이 일반 전송.
- 원문이 답장 이후 삭제 → 참조 "삭제된 메시지"(클릭 불가).
- 비공개 채널 → 원작성자가 현재 멤버일 때만 알림.
- 답장 메시지 수정 → `replyToId` 유지.
- 크로스 채널 답장 금지(동일 채널 검증).

## 테스트

- **단위**
  - 직렬화: `replyTo` 미리보기(평문·길이·첨부·삭제) 정확.
  - 알림: 원작성자 멘션수신자 추가, @멘션 중복 제거, 본인 skip, 비공개 멤버 필터.
  - API: 동일채널·미삭제 검증, 위반 시 참조 무시 전송.
- **Playwright**
  - 답장 → 한 줄 참조 렌더(말줄임) → 클릭 시 원문으로 스크롤+하이라이트.
  - 원작성자 알림(인앱) 수신.

## 영향 파일 (대략)

- 마이그레이션 1 (Review Gate) + `schema.prisma`
- API ~3: 메시지 POST 라우트(검증·저장), 메시지 직렬화, `notification-recipients`(원작성자 합집합·중복제거)
- 클라 ~4: ChatPanel/ChatInput 전송, MessageItem 인용 참조 렌더+클릭, 메시지 타입(DTO)
- 테스트: 단위 + Playwright

기존 **점프 파이프라인 · 멘션 푸시 · 답장 미리보기 strip** 재사용으로 신규 로직 최소화.

## 오픈 / 후속

- 인용 참조에 작성자 아바타 노출 여부(현 설계: 텍스트만, 아바타 생략) — 구현 중 가벼운 토글 가능.
- 모바일에서 한 줄 참조 탭 영역/접근성(롱프레스 메뉴와 충돌 없는지) 확인.
