# 2,000자 초과 메시지 → .txt 첨부 변환 (TASK-6127)

- 작성일: 2026-06-02
- 출처: Notion TASK-6127 "[캠프파이어] 2000자 초과 메시지 첨부파일(.txt) 변환 기능 요청"
- 상태: 설계 승인 완료, 구현 플랜 대기

## 1. 배경 / 문제

현재 채팅 메시지는 2,000자 제한이 있다. 그러나 **클라이언트는 전송을 막지 않고**(`ChatInput.handleSubmit`은 길이 검사 없이 전송), 서버가 `POST /api/v1/channels/[channelId]/messages`에서 400을 반환한다. 사용자 입장에서는 긴 메시지가 **조용히 실패**(옵티미스틱 메시지가 failed로 표시)하는 나쁜 UX다.

이 기능은 2,000자 초과 시 사용자에게 안내하고, 동의하면 본문을 `.txt` 첨부파일로 변환해 전송한다. 받는 사람/본인은 그 파일을 클릭해 **다운로드 없이 모달로 전체 내용을 미리 보고**, 원하면 다운로드도 할 수 있다.

## 2. 확정된 결정사항

| # | 결정 |
|---|---|
| 1 | 첨부 변환 시 메시지 본문 placeholder = `[긴 메시지 — 첨부 참조]` |
| 2 | 스레드 답글 컴포저에도 **동일 적용** |
| 3 | 글자 수 기준은 **2000 상수로 고정**. admin/DB 설정(`site.maxMessageLength`, `getMaxMessageLength()`)은 **완전 폐기** |
| 4 | 코드 언어 자동 변환(.py/.js 등)은 **하지 않음**. 항상 `.txt` (오감지 0%, 최대한 안전) |

## 3. 비목표 (Non-goals)

- 코드 언어 감지/자동 확장자 변환 (휴리스틱·코드펜스 모두 제외)
- 2,000자 기준의 런타임/관리자 설정화 (오히려 제거함)
- 기존 이미지 Lightbox·기타 파일 다운로드 동작 변경 (.txt 외 타입은 현행 유지)
- .txt 외 텍스트 계열(text/csv 등) 프리뷰 (이번 범위는 `text/plain`만)

## 4. 접근 방식

**채택: 클라이언트 변환 + 기존 업로드/첨부 인프라 재사용.**

대안(서버 변환, 전용 send 라우트)은 2,000자 제한과 충돌하거나 불필요한 신규 백엔드를 만든다. 채택안은 신규 백엔드를 **프리뷰 프록시 라우트 1개**로 최소화한다.

핵심 근거(기존 코드 재사용 가능):
- `/api/v1/upload`이 `text/plain`을 이미 화이트리스트 허용 → 클라이언트가 만든 텍스트 Blob 업로드 가능.
- `sendMessage(content, attachments)` / `postThreadReply(content, attachments)` 첨부 전송 경로 존재.
- 첨부 전용 메시지의 빈 본문 처리 선례 존재(`ChatInput.tsx:528`의 `content || '📎'`).
- 스레드 POST 라우트가 이미 첨부를 저장(`thread/route.ts:213-240`).

## 5. 컴포넌트 / 변경 단위

### 5.1 텍스트→파일 변환 헬퍼 (신규, 순수 함수)
- 위치: `apps/web/src/features/chat/lib/long-message.ts` (신규)
- export:
  - `MAX_MESSAGE_LENGTH = 2000` (클라이언트용 단일 상수)
  - `isOverLengthLimit(content: string): boolean`
  - `buildTextAttachmentFile(content: string): File` → `new File([content], "message.txt", { type: "text/plain" })`
  - `LONG_MESSAGE_PLACEHOLDER = '[긴 메시지 — 첨부 참조]'`
- 순수 함수라 단위 테스트 용이.

### 5.2 컴포저 오버플로 인터셉트 (`ChatInput.tsx` 수정)
- `handleSubmit`에서 `content = editorToMarkdown(...)` 직렬화 후:
  - `isOverLengthLimit(content)`가 true면 **전송 중단**하고 확인 상태로 진입(로컬 state `pendingLongMessage`).
- 확인 UI: 기존 `ConfirmDialog` 재사용. 문구 "메시지가 너무 깁니다. 첨부파일로 보낼까요?" / 확인·취소.
  - **취소**: 입력 보존, state 해제, 아무 전송 안 함.
  - **확인**:
    1. `buildTextAttachmentFile(content)` 생성.
    2. 기존 업로드 플로우(`/api/v1/upload`, FormData `file`)로 업로드 → `{fileName,fileSize,mimeType,url}`.
    3. 이미 첨부 중인 파일이 있으면 그 배열에 합류.
    4. `onSend(LONG_MESSAGE_PLACEHOLDER, [..기존첨부, txt첨부], mentionedUserIds)` 호출.
    5. 성공 시 입력창/드래프트 초기화(기존 성공 경로 재사용).
- 길이 측정 기준은 현행과 동일(markdown 직렬화 문자열 길이).
- 업로드 중 로딩/실패 처리는 기존 파일 업로드 UX 패턴을 따른다.

### 5.3 텍스트 프리뷰 모달 (신규 컴포넌트)
- 위치: `apps/web/src/features/chat/components/TextPreviewModal.tsx` (신규)
- 구조: `Lightbox.tsx` 참고 — `createPortal`, 오버레이, ESC/백드롭 닫기.
- props: `{ attachment: { fileName; url }, onClose }`.
- 동작: 마운트 시 프리뷰 프록시(5.4)로 텍스트 로드 → `<pre>` 스크롤 영역에 표시. 헤더에 파일명, 우상단에 **다운로드 버튼**(`<a href={url} download>`, 기존 동작 보존) + 닫기.
- 상태: 로딩 / 에러(불러오기 실패 시 "다운로드" 안내) / 정상.

### 5.4 프리뷰 콘텐츠 프록시 라우트 (신규)
- 위치: `apps/web/src/app/api/v1/attachments/preview/route.ts` (신규)
- `GET /api/v1/attachments/preview?url=<attachmentUrl>`
- 검증/안전:
  - 인증 필요(`auth()`), 미인증 401.
  - `isAllowedAttachmentUrl(url)`로 SSRF 차단 — `/uploads/` 또는 OCI 버킷 prefix만 허용.
  - 서버가 해당 URL을 fetch, **응답 크기 상한**(예: 2,000자 메시지 변환물 수용 + 여유, 가령 1MB) 적용.
  - `Content-Type`을 `text/plain; charset=utf-8`로 강제 반환(원본 헤더 신뢰 안 함).
- 이유: 첨부는 OCI 공개 URL이라 브라우저 직접 fetch는 CORS 불확실 → 서버 경유로 동일 출처 보장.

### 5.5 FileAttachment 분기 (`FileAttachment.tsx` 수정)
- 현재: 이미지 → Lightbox, 그 외 → 즉시 다운로드(`<a download>`).
- 변경: `mimeType === 'text/plain'`인 첨부는 클릭 시 다운로드 대신 `TextPreviewModal` 오픈(로컬 state로 토글).
- 그 외 타입은 **현행 다운로드 동작 그대로**.

### 5.6 2000 고정 + 설정 완전 폐기
대상(웹·어드민 모두 `system-settings.ts`가 중복 존재):
- `apps/web/src/lib/system-settings.ts`: `getMaxMessageLength()` 제거. 서버측 상수 `ABSOLUTE_MAX_MESSAGE_LENGTH = 2000`는 **유지**(서버 안전망 검사가 사용). 클라이언트는 5.1의 `MAX_MESSAGE_LENGTH`를 사용 — 두 상수는 독립적으로 각자 2000(웹/어드민 system-settings가 이미 분리돼 있어 단일 모듈화는 비목표).
- `apps/admin/src/lib/system-settings.ts`: 동일하게 `getMaxMessageLength()` 제거.
- `apps/web/.../channels/[channelId]/messages/route.ts:7,166-169`: `getMaxMessageLength()` 호출 → 상수 `2000`로 대체. 서버 400 검사(`> 2000`)는 안전망으로 **유지**.
- `apps/admin/.../admin/broadcast/route.ts:7,46-49`: 동일 대체.
- `apps/admin/src/app/settings/page.tsx:44`: `site.maxMessageLength` 설정 row **삭제**(관리자 UI에서 노출 제거).
- `packages/shared/src/schemas/message.ts`: Zod `.max(2000)` **유지**(안전망).
- 테스트: `apps/web/src/lib/__tests__/system-settings.test.ts:16,67-74` 의 `getMaxMessageLength` 케이스 제거/정리.
- **DB**: `site.maxMessageLength`는 key-value 설정 행(스키마 컬럼 아님) → **Prisma 마이그레이션 불필요**. 운영 DB에 해당 행이 있으면 1회성 삭제(또는 seed에서 제거). 무시해도 코드가 더 이상 읽지 않으므로 기능상 무해.

### 5.7 스레드 답글 패리티
- 스레드 컴포저는 동일 `ChatInput`을 사용(`ThreadPanel.tsx:264-265`, `onSend={postThreadReply}`)하므로 5.2 로직이 **자동 적용**.
- `postThreadReply(content, attachments)` → `POST /api/v1/messages/[messageId]/thread`가 이미 첨부 저장(`route.ts:213-240`)·2000 하드코딩(`:163`)이라 **라우트 변경 불필요**. 동작 검증만 수행.

## 6. 데이터 흐름

```
[입력 2000자 초과] → ChatInput.handleSubmit
   └─ isOverLengthLimit? yes → ConfirmDialog
        ├─ 취소 → 입력 보존, 종료
        └─ 확인 → buildTextAttachmentFile()
                   → POST /api/v1/upload (text/plain)
                   → onSend('[긴 메시지 — 첨부 참조]', [txt첨부])
                   → (메인) sendMessage REST / (스레드) postThreadReply
                   → 메시지 게시(첨부 포함)

[첨부 클릭] FileAttachment
   └─ mimeType==='text/plain' → TextPreviewModal
        → GET /api/v1/attachments/preview?url=... (서버 프록시, 검증·크기상한)
        → <pre> 전체 표시 + 다운로드 버튼
```

## 7. 에러 / 엣지 케이스

- **업로드 실패**: 확인 후 업로드 실패 시 토스트로 알리고 입력 보존(전송 안 됨). 기존 업로드 실패 UX 준용.
- **빈 본문 + 첨부만**: 기존 `content || '📎'` 동작과 충돌 없음(이 기능은 본문이 2000자 초과인 경우에만 발동).
- **본문 2000자 초과 + 기존 파일 첨부 동시**: 본문만 .txt로 변환해 첨부 배열에 합류, 한 메시지로 전송.
- **프리뷰 로드 실패/대용량**: 모달이 에러 상태로 "다운로드로 확인" 안내. 프록시는 크기 상한 초과 시 413/에러.
- **권한**: 프리뷰 프록시는 인증 필수 + `isAllowedAttachmentUrl`로 임의 URL 프록시(SSRF) 차단. (주의: 현재 첨부 URL은 채널 권한과 무관한 공개 URL이므로, 본 라우트는 "캠프파이어가 허용한 스토리지 URL"만 중계하고 별도 채널 ACL은 두지 않음 — 기존 첨부 접근 모델과 동일 수준.)

## 8. 테스트 전략

- **단위**: `long-message.ts`(길이 판정/파일 생성/상수), 프리뷰 프록시(허용 URL만 통과, 크기 상한, content-type 강제).
- **컴포넌트**: `TextPreviewModal`(로딩→정상→다운로드 버튼 존재, 에러 상태), `FileAttachment`(text/plain 클릭 시 모달, 그 외 다운로드).
- **E2E(Playwright)**: 2000자 초과 입력 → 팝업 → 확인 → 첨부 메시지 게시 → 첨부 클릭 → 모달에 전체 내용 표시. 스레드 답글에서도 동일 시나리오 1건.
- **회귀**: 설정 폐기 후 `system-settings.test.ts` 통과, 메시지/브로드캐스트 라우트 2000 검사 동작.

## 9. 영향 범위 / 리스크

- **중간 리스크**: 5.6 설정 폐기는 web+admin 양쪽 + 관리자 설정 페이지를 건드림. 마이그레이션은 없지만 관리자 UX 변화이므로 PR에 명시.
- **낮은 리스크**: 프리뷰 프록시는 신규·격리. 컴포저 인터셉트는 기존 전송 경로 분기.
- **금지 영역 확인**: Prisma migrations·NextAuth·Socket.io room/event·LiveKit·deploy.sh 미수정(설정 폐기는 key-value 데이터라 마이그레이션 불필요).

## 10. 작업량 추정

- 5.1 헬퍼 + 5.2 컴포저 인터셉트: ~0.5일
- 5.3 프리뷰 모달 + 5.5 FileAttachment 분기: ~0.5일
- 5.4 프리뷰 프록시 라우트: ~0.5일
- 5.6 설정 폐기 + 5.7 스레드 검증 + 테스트: ~0.5일
- **핵심 합계: 약 2일 (1.5~2.5일)**
