# 클래스 커스텀 이모지 설계

- 날짜: 2026-06-02
- 상태: 승인됨 (브레인스토밍 완료)
- 범위: 슬랙식 커스텀 이모지 — 클래스 구성원이 이미지를 업로드해 `:이름:`으로 메시지·리액션에 사용

## 배경

채팅(Discord/Slack형)에 클래스별 커스텀 이모지를 추가한다. 기존 인프라가 상당 부분 받쳐준다: `Reaction.emoji`가 `VarChar(32)`라 `:name:` 식별자를 그대로 담을 수 있고(리액션 스키마 변경 불필요), 전송 시 표준 shortcode를 native로 바꾸는 `replaceEmojiShortcodes()`가 있으며, 브랜딩 로고·첨부파일이 쓰는 OCI(+로컬 폴백) 업로드 헬퍼를 재사용할 수 있고, emoji-mart 피커는 `custom` prop을 지원한다.

## 결정 사항 (브레인스토밍)

1. **스코프 = 클래스별**: 클래스마다 독립된 커스텀 이모지 세트. 다른 클래스엔 미노출.
2. **등록 권한 = 누구나(클래스 구성원)**: 슬랙식 자유 등록. 남용 대비로 **삭제는 작성자 또는 매니저**.
3. **자동완성 = Phase 2**: MVP는 피커 선택만. `:` 타이핑 자동완성(TipTap 확장)은 후속.
4. **애니메이션 = GIF 허용**: png/webp/jpg + gif.
5. **렌더링 = `:name:` 보관 + 표시 시점 이미지 치환**(슬랙 방식): 콘텐츠엔 `:name:`만, 표시 때 클래스 맵에서 이미지 해석. 이름변경·교체·삭제에 견고.

## 데이터 모델 (⚠️ Review Gate: Prisma 마이그레이션 — 오너 승인 필요)

```prisma
model CustomEmoji {
  id          String   @id @default(uuid())
  classId     String   @map("class_id")
  name        String   @db.VarChar(48)   // 소문자 영숫자 + _ - (콜론 제외 저장)
  imageUrl    String   @map("image_url") @db.VarChar(500)
  mimeType    String   @map("mime_type") @db.VarChar(64)
  createdById String   @map("created_by_id")
  createdAt   DateTime @default(now()) @map("created_at")

  class     Class @relation(fields: [classId], references: [id], onDelete: Cascade)
  createdBy User  @relation(fields: [createdById], references: [id])

  @@unique([classId, name])
  @@index([classId])
  @@map("custom_emojis")
}
```
- `Class`에 `customEmojis CustomEmoji[]`, `User`에 역참조(named relation) 추가.
- 리액션 스키마는 **변경 없음**.
- 워크트리엔 DB가 없으므로 `prisma migrate diff`로 오프라인 마이그레이션 생성([[reference_offline_prisma_migration]]).

## 공유 검증 (`packages/shared`)

- `CUSTOM_EMOJI_NAME_RE = /^[a-z0-9][a-z0-9_-]{1,30}$/` — 소문자 영숫자 시작, 2~31자, `_`/`-` 허용. 콜론 없이 저장.
- `isValidCustomEmojiName(name): boolean` 순수 함수(단위 테스트).
- 한도 상수: `CUSTOM_EMOJI_MAX_BYTES = 256 * 1024`, `CUSTOM_EMOJI_PER_CLASS_MAX = 200`, 허용 mime `['image/png','image/webp','image/jpeg','image/gif']`.

## 백엔드

### 등록/조회/삭제 API

- `GET /api/v1/classes/[classId]/custom-emoji` — 권한: 채널 콘텐츠 접근(enrollment). 응답 `{ data: { emojis: [{ id, name, imageUrl, mimeType }] } }`.
- `POST /api/v1/classes/[classId]/custom-emoji` — 권한: enrollment(누구나). multipart(이미지 + name). 검증: `isValidCustomEmojiName`, mime 화이트리스트, 바이트 한도, `(classId,name)` 유일(중복 409), 클래스당 개수 상한(초과 409). 업로드는 기존 OCI/로컬 헬퍼 재사용 — 경로 `custom-emoji/{classId}/{uuid}.{ext}`. 생성 후 `CustomEmoji` row. 응답 생성된 emoji DTO.
- `DELETE /api/v1/classes/[classId]/custom-emoji/[emojiId]` — 권한: 작성자(`createdById === user`) 또는 매니저(`isManagementRole`)/ADMIN. row 삭제(스토리지 객체 삭제는 best-effort, 실패 무시).

> 업로드 구현은 브랜딩(`/api/v1/classes/[classId]/branding/upload`) 또는 첨부(`/api/v1/upload`)의 OCI/로컬 분기 헬퍼를 그대로 따른다.

## 프론트엔드

### 클라이언트 데이터 — `useCustomEmoji(classId)`

- `apps/web/src/features/chat/hooks/useCustomEmoji.ts`: 클래스 진입 시 `GET .../custom-emoji` 1회 로드, `Map<name, { url, mimeType }>` 캐시 + 원본 배열. 등록/삭제 시 갱신(`custom-emoji-changed` window 이벤트 or 반환된 mutate). `MarkdownContent`·`ReactionBar`·`EmojiPicker`가 공유.
- 맵 주입 경로: ChatPanel(또는 상위)에서 훅 호출 → context 또는 prop으로 하위에 전달. 과한 prop drilling 회피 위해 경량 React context(`CustomEmojiContext`) 권장.

### 이모지 피커 (emoji-mart)

- `EmojiPickerButton`에 클래스 커스텀 이모지를 `custom` prop으로 주입: `custom={[{ id: 'campfire', name: '커스텀', emojis: [{ id: name, name, keywords:[name], skins:[{ src: url }] }] }]}`.
- `onEmojiSelect`: 커스텀(=`emoji.src` 있거나 native 없음)이면 `:name:` 산출, 표준이면 기존 `emoji.native`. 콜백 시그니처는 현 `onSelect(string)` 유지(커스텀은 `:name:` 문자열).
- "이모지 추가" 버튼을 피커 하단에 노출 → 업로드 모달 오픈.

### 등록 모달 — `CustomEmojiUploadModal`

- 이미지 선택(미리보기) + name 입력(실시간 `isValidCustomEmojiName` 검증·중복 안내) → POST. 성공 시 캐시 갱신 + 토스트. GIF 미리보기 동작.
- 관리(목록/삭제)도 같은 모달의 목록 탭에 둠: 각 emoji + 삭제 버튼(권한 있을 때).

### 메시지 본문 렌더 — `MarkdownContent`

- 렌더 파이프라인에서 텍스트 중 `:[a-z0-9_-]+:` 토큰을 스캔해, 클래스 맵에 있으면 인라인 `<img class="inline-block h-5 w-5 align-text-bottom" src={url} alt={`:${name}:`}>`로 치환. 맵에 없으면 원문 텍스트 유지(표준 shortcode·일반 텍스트 안전). code fence/inline code 안은 제외(기존 `replaceEmojiShortcodes`의 코드펜스 회피 패턴 참고).
- 표준 이모지: 전송 시 `replaceEmojiShortcodes`가 native로 바꾸므로 본문엔 native가 들어옴(기존 유지). 커스텀은 전송 시 변환하지 않고 `:name:` 그대로 저장 → 표시 시 이미지화.

### 리액션 — `ReactionBar`

- 칩 렌더 시 `r.emoji`가 `:name:` 형태이고 클래스 맵에 매칭되면 `<img>`(작게), 아니면 기존 `<span>{r.emoji}</span>`.
- 리액션 추가 경로(피커 → POST reactions)는 기존 그대로; 커스텀 선택 시 `:name:`가 emoji로 전달됨(≤32자).

## 데이터 흐름

- 등록: 피커 "이모지 추가" → 모달 업로드 → POST → 스토리지+DB → 캐시 갱신 → 피커·렌더 즉시 반영.
- 사용(메시지): 피커에서 커스텀 선택 → 입력창에 `:name:` 삽입 → 전송(본문에 `:name:` 보관) → 수신측 MarkdownContent가 맵으로 이미지 렌더.
- 사용(리액션): 피커에서 커스텀 선택 → POST reactions emoji=`:name:` → ReactionBar가 맵으로 이미지 렌더.

## 권한 / 엣지

- 등록: enrollment 보유자 누구나. 삭제: 작성자 또는 매니저/ADMIN.
- 미존재/삭제된 `:name:`: 본문·리액션 모두 텍스트(`:name:`)로 표시(이미지 깨짐 없음).
- 이름 충돌: `(classId,name)` 유일 — 중복 등록 409.
- 용량/타입/개수 초과: 400/409 + 명확 메시지.
- DM 채널: 연결된 classId의 커스텀 이모지 맵 사용.
- XSS: name은 정규식 화이트리스트, imageUrl은 업로드 결과(신뢰 OCI/로컬)만. `<img src>`만 사용.

## 테스트

- 단위: `isValidCustomEmojiName`(유효/무효 케이스), `:name:`→이미지 토큰 치환(맵 매칭/미매칭/코드펜스 제외).
- API: GET(enrollment 403), POST(검증·유일·용량·개수·권한), DELETE(작성자/매니저만).
- 컴포넌트: `MarkdownContent` 커스텀 이모지 이미지 렌더, `ReactionBar` 커스텀 리액션 이미지, `CustomEmojiUploadModal` 검증·업로드·삭제, EmojiPicker 커스텀 주입+선택 시 `:name:` 산출.

## 비범위 (Out of scope)

- `:` 타이핑 자동완성(Phase 2, TipTap 확장).
- 이모지 이름변경, 전역(플랫폼) 이모지, 사용량 통계, 이모지 별칭.
- 표준 이모지 동작 변경.

## Review Gate 항목

1. **Prisma 마이그레이션**: `custom_emojis` 테이블 + Class/User 역참조. (소켓·LiveKit·NextAuth 무관)
