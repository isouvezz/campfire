# 비속어 필터 설계 (2026-06-07)

## 목표

채팅 메시지에 포함된 비속어를 서버에서 자동으로 **마스킹**(`*`로 치환)하여 저장·표시한다. 사용자 경험을 끊지 않으면서(전송 차단 없음) 부적절한 표현의 노출을 줄이는 것이 목적이다. 추가로 비속어가 감지되면 **관리자 Slack 채널로 알림**을 보내 사후 대응이 가능하게 한다.

## 결정 사항 (브레인스토밍 합의)

| 항목 | 결정 |
|---|---|
| 동작 방식 | **마스킹** — 메시지는 전송되되 비속어 부분만 `*`로 치환 |
| 적용 범위 | **채팅 메시지 본문만** (일반 채팅·DM·강의 채팅의 전송 + 수정). 라운지·자동메시지·메타데이터(채널명/닉네임 등)는 v1 제외 |
| 단어 목록 | **레포 내 정적 목록** (`@campfire/shared`). 어드민 DB 관리는 v1 제외 |
| 적용 지점 | **서버전용** — 저장 직전. 클라이언트 미리보기 없음 |
| Slack 알림 | 비속어 감지 시 관리자 Slack webhook으로 발송. **원문 + 걸린 단어 + 작성자 + 채널 + 메시지 딥링크** 포함. **fire-and-forget**(발송 실패해도 메시지 전송엔 영향 없음). 도배 방지 **best-effort 스로틀**(프로세스별 사용자당 60초 5건, 초과분 조용히 드롭) |
| 확장성 | **주입형 설계** — `maskProfanity(text, words)`가 목록을 인자로 받아, 향후 DB 목록으로 교체 시 핵심 로직 재작성 불필요 |

## 비범위 (v1 제외)

- 라운지 메시지, 자동메시지, 채널명·그룹명·닉네임·상태메시지 등 메타데이터 필터링
- 어드민 페이지에서의 단어 목록 관리(DB 모델·CRUD·UI·캐시 무효화)
- 완전 자모분해 기반 매칭(예: `ㅅ1ㅂ`을 분해해 `시발`로 환원)
- 클라이언트 측 실시간 미리보기 마스킹
- 전송 차단·경고 표시(마스킹만, 차단 안 함)
- 감지 이력 DB 적재·신고함 연동 (Slack 알림으로 갈음)
- 크로스프로세스 통합 스로틀(프로세스별 인메모리로 충분, 정확한 전역 제한 아님)

이들은 주입형 설계와 단계적 확장으로 후속 작업에서 추가 가능하다.

## 아키텍처

### 컴포넌트

`@campfire/shared`의 기존 플랫 파일 컨벤션(`file-types.ts` + 동일위치 `.test.ts`)을 따른다:

```
packages/shared/src/
  profanity-filter.ts        # PROFANITY_WORDS 정적 목록 + maskProfanity 순수함수 + 정규식 빌더
  profanity-filter.test.ts   # 단위 테스트 (동일 위치)
```

- **`profanity-filter.ts`**
  - `scanProfanity(text: string, words?: string[]): { masked: string; matches: string[] }` — 순수함수. 한 번의 패스로 마스킹 결과(`masked`)와 걸린 원문 조각 목록(`matches`)을 함께 반환. 마스킹과 알림이 같은 감지 결과를 공유하게 한다.
  - `maskProfanity(text: string, words?: string[]): string` — `scanProfanity(...).masked` 편의 래퍼(마스킹만 필요한 호출부·테스트용).
  - `export const PROFANITY_WORDS: string[]` — 보수적으로 큐레이션된 한국어 비속어 + 소수 영문.
  - 내부 헬퍼: 금지어 → 우회허용 정규식 빌더. 기본 목록 정규식은 모듈 로드 시 1회 컴파일.
  - `formatProfanitySlackPayload(info): { text: string }` — 순수함수. 감지 정보(작성자·채널·원문·걸린 단어·딥링크)를 받아 Slack webhook 본문 JSON을 만든다. I/O 없음(테스트 가능). 딥링크 URL은 호출부(앱 레이어)에서 만들어 넘긴다.
- **`index.ts`** — `scanProfanity`, `maskProfanity`, `PROFANITY_WORDS`, `formatProfanitySlackPayload` re-export.

> **순수성 유지**: `@campfire/shared`는 I/O·설정에 의존하지 않는다. 실제 Slack 발송(fetch)·딥링크 생성·스로틀·설정 읽기는 각 앱(`apps/api`, `apps/web`)의 얇은 sender가 담당한다. 감지·포맷만 shared의 순수함수로 공유한다.

함수가 목록을 **선택적으로 주입받으므로**(`words?`), 향후 DB 캐시 로더에서 읽은 목록을 넘기도록 호출부만 교체하면 어드민 관리형으로 확장된다. 핵심 매칭 로직은 그대로 재사용.

> 호출부는 `maskProfanity(content)` 형태로 내부 정적 목록을 쓴다(별도 목록 import 불필요). 향후 DB화 시 `maskProfanity(content, dbWords)`로만 바꾼다.

### 데이터 흐름

메시지 저장 단일 관문이 없으므로(Socket·REST 경로 분산), 각 저장 지점에서 명시적으로 호출한다:

```
검증(스키마)
  → const { masked, matches } = scanProfanity(content)
  → prisma.create/update({ content: masked })   // 저장은 마스킹본
  → if (matches.length) sendProfanityAlert({ author, channel, original: content, matches, messageId, ... })  // fire-and-forget
```

저장되는 `content` 자체가 이미 마스킹된 값이므로, 이후 브로드캐스트·fanout·푸시·표시 전 경로가 자동으로 마스킹된 텍스트를 사용한다(추가 처리 불필요). Slack 알림은 `matches`가 있을 때만, **원문**(`content`)을 담아 발송한다.

### Slack 모더레이션 알림

각 앱에 얇은 sender를 둔다:

- `apps/api/src/lib/moderation/notify-profanity.ts` — Socket 경로(전송·수정)에서 호출.
- `apps/web/src/lib/moderation/notify-profanity.ts` — REST 경로(전송·수정)에서 호출.

각 sender의 책임:
1. **설정 읽기**: webhook URL과 공개 베이스 URL을 config 모듈 경유로 읽는다. webhook 미설정 시 **조용히 no-op**(기능 비활성, 에러 없음).
2. **딥링크 생성**: `${BASE_URL}/c/${classId}/${channelType === 'DM' ? 'dm' : 'chat'}/${channelId}?msg=${messageId}`.
3. **스로틀**: 모듈 레벨 `Map<userId, number[]>`로 최근 발송 시각을 추적, 60초 내 5건 초과 시 드롭(프로세스별 best-effort).
4. **포맷**: `formatProfanitySlackPayload(info)`(shared 순수함수)로 본문 생성.
5. **발송**: `fetch(webhookUrl, { method: 'POST', ..., signal: AbortSignal.timeout(3000) })`. `try/catch`로 모든 에러 삼킴 — 절대 메시지 전송 흐름을 깨지 않는다. `await`하지 않거나(`void`) 호출부에서 결과를 무시한다.

#### 설정 (config 모듈 경유)

| 변수 | 위치 | 설명 |
|---|---|---|
| `SLACK_MODERATION_WEBHOOK_URL` | `apps/api/src/config/env.ts`, `apps/web/src/lib/env.ts` | optional. 비속어 알림 Slack incoming webhook. 미설정 시 알림 비활성 |
| `APP_BASE_URL` | 동일 두 파일 | optional, 기본값 `https://campfire.likelion.net`. 딥링크 절대 URL 생성용 |

> 두 변수 모두 **서버 전용**(클라이언트 번들 노출 금지 — `NEXT_PUBLIC_` prefix 사용 안 함). webhook URL은 비밀이므로 `.env`·서버 환경에만 둔다.

### 적용 지점 (4곳, 서버전용)

메시지 전송·수정이 Socket·REST 양쪽에 각각 존재한다:

| 경로 | 파일 | 위치 |
|---|---|---|
| Socket 메시지 전송 | `apps/api/src/socket/chat-handler.ts` | `content: parsed.data.content` (≈ L279) |
| Socket 메시지 수정 | `apps/api/src/socket/chat-handler.ts` | `data: { content: parsed.data.content }` (≈ L449) |
| REST 메시지 전송 | `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` | `content: parsed.data.content` (≈ L248) |
| REST 메시지 수정 | `apps/web/src/app/api/v1/messages/[messageId]/route.ts` | `data: { content: parsed.data.content }` (≈ L37) |

> 주의: `apps/web`과 `apps/api`는 별도 프로세스이며, 네 경로 모두 동일한 `@campfire/shared`의 `scanProfanity`를 import 한다. 저장은 `masked`, 알림은 `matches` 기준.
> 멘션 파싱(`parseContentMentions`)·멘션 ID는 **원문** 기준 그대로 두고, `content:` 필드에 저장되는 값만 마스킹한다(멘션 로직 무수정).
> 각 경로는 해당 프로세스의 sender(`notify-profanity.ts`)를 호출한다(Socket→api sender, REST→web sender). 딥링크에 필요한 `classId`·`channelType`은 각 경로가 이미 로드하는 channel/message 레코드에서 얻는다(수정 경로는 channel 필드 include가 필요할 수 있음).

## 매칭 로직

### 정규화 + 우회변형 허용

한국어 비속어는 글자 사이 우회문자 삽입(`시1발`, `시 발`, `시.발`)이 흔하다. v1에서 현실적인 수준으로 대응:

1. 각 금지어를 정규식으로 변환하되, 글자 사이에 **흔한 우회문자 0개 이상**을 허용한다.
   - 허용 우회문자 클래스(예시): 공백류, 숫자, 일부 특수문자(`._*~^-` 등).
   - 예: `시발` → `시[\s\d._*~^-]*발`
2. 원문에서 매칭된 구간을 찾아 **매칭 길이만큼 `*`로 치환**한다.
   - 예: `시발놈` → `**놈` (매칭된 두 글자만 치환, 우회문자 포함 시 그 길이만큼)
3. 자음 약어(`ㅅㅂ`, `ㅂㅅ` 등)는 분해 로직 대신 **목록에 직접 항목으로 등록**한다.
4. 영문 욕설은 **소문자 정규화 후** 매칭(`fuck`, `shit` 등 소수만 v1 포함).

### false positive 방어

- 목록은 **보수적으로 큐레이션**한다. 짧은 일반어가 부분 매칭되지 않도록 주의(예: `발` 단독 금지 금어 추가 금지).
- 정상 단어가 비속어를 부분 포함하는 경우의 과탐을 단위 테스트로 회귀 방지(아래 테스트 참조).
- 매칭은 대소문자 무시(영문)하되, 한국어는 그대로.

## 에러 처리

- `maskProfanity`는 순수 문자열 변환이며 throw하지 않는다. 빈 문자열·비매칭 입력은 원문 그대로 반환.
- 목록이 비어 있으면(`words.length === 0`) 원문 그대로 반환.
- 정규식 빌드는 모듈 로드 시 1회 컴파일하여 메시지마다 재컴파일하지 않는다(핫패스 성능).

## 테스트

`packages/shared/src/profanity-filter.test.ts` (vitest) — 순수함수만 테스트(I/O 없는 부분):

- 기본 매칭: 금지어가 `*`로 치환된다(`maskProfanity`).
- 길이 보존: 치환 후 문자열 길이가 매칭 구간 길이만큼 `*`로 동일 보존.
- 우회변형: 공백·숫자·특수문자 삽입(`시 발`, `시1발`)이 매칭·마스킹된다.
- 자음 약어: 목록 등록된 `ㅅㅂ` 등이 마스킹된다.
- 영문 욕설: 대소문자 혼합(`FuCk`)이 매칭된다.
- false positive: 비속어를 부분 포함하는 정상어가 가려지지 않는다.
- 무변경: 빈 문자열·일반 문장·빈 목록은 원문 그대로 반환.
- 다중 매칭: 한 문장에 여러 금지어가 모두 치환된다.
- `scanProfanity`: 비속어 포함 시 `matches`에 걸린 조각이 담기고, 정상 문장은 `matches`가 빈 배열.
- `formatProfanitySlackPayload`: 작성자·채널·원문·딥링크가 본문 텍스트에 포함된다.

> sender(fetch·스로틀)는 외부 I/O라 단위 테스트 비대상. 스로틀 로직이 복잡해질 경우에만 순수 함수로 분리해 테스트.

## 검증 (Definition of Done)

- `pnpm verify` exit 0 (lint + typecheck + test)
- `profanity-filter.test.ts` 전 케이스 통과
- 4개 적용 지점(Socket 전송/수정, REST 전송/수정)에서 저장 전 `scanProfanity` 호출 + 감지 시 sender 호출이 명시적으로 존재
- webhook 미설정 환경에서 메시지 전송이 정상 동작(알림 no-op)
- 금지 영역(Prisma migration, Socket room/event 구조, .env 등) 미수정 — config 모듈에 optional 변수 추가만 해당
